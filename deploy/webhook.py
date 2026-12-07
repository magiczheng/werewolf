#!/usr/bin/env python3
"""Receive signed GitHub workflow events and queue deployment without polling."""
import fcntl
import hashlib
import hmac
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import socket
import sys
from uuid import uuid4

from auto_update import Deployer, REPO, atomic_write, candidate, log

PATH = '/hooks/werewolf-deploy'
INBOX = Path('/var/lib/werewolf-webhook')
MAX_PAYLOAD = 1024 * 1024


def webhook_run(event, body, signature, secret):
    expected = 'sha256=' + hmac.new(secret, body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected.encode(), signature.encode('utf-8')):
        raise PermissionError('Invalid webhook signature')
    payload = json.loads(body)
    if event == 'ping' and payload.get('repository', {}).get('full_name') == REPO:
        return None
    if event != 'workflow_run' or payload.get('action') != 'completed':
        return None
    if payload.get('repository', {}).get('full_name') != REPO:
        return None
    run = payload['workflow_run']
    return run if candidate(run, {}) else None


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != PATH:
            self.send_error(404)
            return
        try:
            size = int(self.headers.get('Content-Length', '0'))
            if not 0 < size <= MAX_PAYLOAD:
                self.send_error(413)
                return
            self.connection.settimeout(5)
            body = self.rfile.read(size)
            if len(body) != size:
                self.send_error(400)
                return
            run = webhook_run(self.headers.get('X-GitHub-Event'), body,
                              self.headers.get('X-Hub-Signature-256', ''), self.server.secret)
            if run:
                atomic_write(INBOX / (uuid4().hex + '.json'), json.dumps(run))
                log('webhook_queued', run_id=run['id'], revision=run['head_sha'])
        except PermissionError:
            self.send_error(401)
            return
        except (ValueError, TypeError, KeyError, AttributeError, socket.timeout):
            self.send_error(400)
            return
        self.send_response(202 if run else 204)
        self.end_headers()


def deploy_pending():
    # The lock is also used by the existing manual deploy command.
    deployer = Deployer('/opt/werewolf')
    with (deployer.root / 'deploy.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        pending = [(json.loads(path.read_text()), path) for path in INBOX.glob('*.json')]
        pending.sort(key=lambda entry: (int(entry[0]['run_number']), int(entry[0].get('run_attempt', 1))), reverse=True)
        for run, path in pending:
            # Consume before attempting, so a failed release does not trigger an endless loop.
            # GitHub can redeliver a failed event, and activation still handles rollback.
            path.unlink()
            release = candidate(run, deployer.read_state())
            if release:
                log('webhook_deploying', **release)
                try:
                    deployer.deploy_image(release)
                except Exception as error:
                    log('webhook_deployment_failed', error=str(error), **release)
                    raise


if __name__ == '__main__':
    if sys.argv[1:] == ['--deploy-pending']:
        deploy_pending()
    else:
        server = ThreadingHTTPServer(('127.0.0.1', 8931), Handler)
        server.secret = (Path(os.environ['CREDENTIALS_DIRECTORY']) / 'webhook-secret').read_bytes().strip()
        server.serve_forever()
