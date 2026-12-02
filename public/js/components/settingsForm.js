import { ROLE_LIMITS, summarizeBoard } from '../gameRules.js';
import { roleArt } from './roleArt.js';
import { el } from '../ui.js';
import { ROLE_META, ROLE_KEYS, DEFAULT_BOARDS, PLAYER_COUNTS, RULES_LABELS } from '../constants.js';

export function buildSettingsForm(initial) {
  const st = { playerCount: initial.playerCount, judgeMode: !!initial.judgeMode,
    roles: { ...initial.roles }, rules: { ...initial.rules } };
  const compact = el('div', { class: 'col settings-form' });
  const content = el('div', { class: 'col room-settings-body' });
  const validation = el('p', { class: 'room-settings-error bad-text', role: 'status', hidden: true });
  let advancedButton;
  let draft;
  let section = 'roles';
  let onChange = () => {};
  const done = el('button', { class: 'btn-primary', type: 'button', click: () => {
    st.roles = draft.roles;
    st.rules = draft.rules;
    dialog.close();
    render();
  } }, '完成');
  const dialog = el('dialog', { class: 'room-settings-dialog', 'aria-labelledby': 'room-settings-title',
    close: () => {
      if (dialog.open) return;
      draft = null;
      advancedButton?.focus({ preventScroll: true });
    },
    click: e => { if (e.target === dialog) dialog.close(); },
  }, el('div', { class: 'room-settings-panel' }, [
    el('div', { class: 'spread room-settings-header' }, [
      el('h2', { id: 'room-settings-title' }, '角色与规则'),
      el('button', { class: 'btn-ghost', type: 'button', click: () => dialog.close() }, '取消'),
    ]),
    content,
    validation,
    el('div', { class: 'room-settings-footer' }, done),
  ]));
  const root = el('div', {}, [compact, dialog]);

  function renderDetails() {
    const focusLabel = document.activeElement?.getAttribute('aria-label');
    const scrollTop = content.scrollTop;
    const stats = summarizeBoard(draft.roles, st.playerCount);
    const sections = [['roles', '角色配置'], ['rules', '进阶规则']];
    const tabs = el('div', { class: 'room-settings-tabs', 'aria-label': '配置项目' }, sections.map(([key, label]) =>
      el('button', { type: 'button', 'aria-label': label, 'aria-pressed': String(section === key), click: () => {
        section = key;
        renderDetails();
        content.scrollTop = 0;
      } }, label)));
    const roles = () => el('div', { class: 'col' }, [
      el('div', { class: 'spread' }, [
        el('span', { class: 'hint', role: 'status' }, '已配置 ' + stats.total + ' / ' + st.playerCount + ' 人'),
        el('a', { class: 'role-catalog-link', href: '/roles.html', target: '_blank', rel: 'noopener' }, '角色图鉴 ↗'),
      ]),
      el('div', { class: 'steppers' }, ROLE_KEYS.map(key => {
        const meta = ROLE_META[key];
        const count = draft.roles[key] || 0;
        return el('div', { class: 'stepper role-option' + (count ? ' active' : '') + (meta.camp === 'wolf' ? ' wolf' : '') }, [
          roleArt(key, { className: 'role-option-art', full: true }),
          el('div', { class: 'stepper-label' }, [el('span', { class: 'stepper-name' }, meta.name), el('small', {}, meta.sub)]),
          el('div', { class: 'stepper-ctrl' }, [
            el('button', { class: 'step-btn', type: 'button', 'aria-label': '减少' + meta.name, disabled: count === 0,
              click: () => { draft.roles[key] = count - 1; renderDetails(); } }, '−'),
            el('span', { class: 'stepper-val' }, String(count)),
            el('button', { class: 'step-btn', type: 'button', 'aria-label': '增加' + meta.name, disabled: count >= ROLE_LIMITS[key],
              click: () => { draft.roles[key] = count + 1; renderDetails(); } }, '+'),
          ]),
        ]);
      })),
    ]);
    const rules = () => el('div', { class: 'room-rule-list' }, RULES_LABELS.map(([key, label]) =>
      el('div', { class: 'toggle-row' }, [
        el('span', { class: 'toggle-label small' }, label),
        el('button', { class: 'switch' + (draft.rules[key] ? ' on' : ''), type: 'button', 'aria-pressed': String(draft.rules[key]),
          'aria-label': label, click: () => { draft.rules[key] = !draft.rules[key]; renderDetails(); } }),
      ])));
    content.innerHTML = '';
    content.appendChild(tabs);
    content.appendChild(section === 'roles' ? roles() : rules());
    content.scrollTop = scrollTop;
    done.disabled = !stats.valid;
    validation.hidden = stats.valid;
    validation.textContent = '已配置 ' + stats.total + ' / ' + st.playerCount + ' 人。至少一名狼人且少于好人。';
    if (focusLabel) {
      const replacement = [...content.querySelectorAll('[aria-label]')].find(n => n.getAttribute('aria-label') === focusLabel);
      if (replacement && !replacement.disabled) replacement.focus({ preventScroll: true });
    }
  }

  function render() {
    const focus = document.activeElement;
    const focusLabel = focus?.getAttribute('aria-label');
    const focusId = focus?.id;
    const stats = summarizeBoard(st.roles, st.playerCount);
    const options = el('div', { class: 'setup-options' }, [
      el('div', { class: 'field' }, [
        el('label', { for: 'player-count' }, '游戏人数'),
        el('select', { class: 'input', id: 'player-count', change: e => {
          const count = Number(e.target.value);
          if (count === st.playerCount) return;
          st.playerCount = count;
          st.roles = { ...DEFAULT_BOARDS[count] };
          render();
        } }, PLAYER_COUNTS.map(n => el('option', { value: n, selected: n === st.playerCount }, n + ' 人'))),
      ]),
      el('div', { class: 'field' }, [
        el('span', { class: 'setup-label' }, '主持方式'),
        el('div', { class: 'room-mode-options', 'aria-label': '主持方式' },
          [[false, '自动'], [true, '法官']].map(([judgeMode, label]) => el('button', {
            type: 'button', 'aria-label': label + '模式', 'aria-pressed': String(st.judgeMode === judgeMode),
            click: () => { st.judgeMode = judgeMode; render(); },
          }, label))),
      ]),
    ]);
    advancedButton = el('button', { class: 'room-settings-trigger', type: 'button', 'aria-haspopup': 'dialog',
      'aria-label': '角色与规则', click: () => {
        draft = { roles: { ...st.roles }, rules: { ...st.rules } };
        section = 'roles';
        renderDetails();
        content.scrollTop = 0;
        dialog.showModal();
      },
    }, [
      el('span', { class: 'room-settings-trigger-title' }, '角色与规则'),
      el('span', { class: 'room-settings-trigger-summary' }, stats.wolves + ' 狼 · ' + stats.gods + ' 神 · ' + stats.villagers + ' 民'),
      el('span', { 'aria-hidden': 'true', class: 'room-settings-chevron' }, '›'),
    ]);
    compact.innerHTML = '';
    compact.appendChild(options);
    compact.appendChild(advancedButton);
    if (!stats.valid) compact.appendChild(el('p', { class: 'room-settings-error bad-text', role: 'status' },
      '角色需共 ' + st.playerCount + ' 人，至少一名狼人且少于好人。'));
    if (focusLabel || focusId) requestAnimationFrame(() => {
      const replacement = [...root.querySelectorAll('[aria-label], [id]')]
        .find(n => (focusLabel && n.getAttribute('aria-label') === focusLabel) || (focusId && n.id === focusId));
      if (replacement && !replacement.disabled) replacement.focus({ preventScroll: true });
    });
    onChange({ ok: stats.valid });
  }

  render();
  return {
    root,
    getConfig: () => JSON.parse(JSON.stringify(st)),
    applyBoard(board) {
      st.playerCount = board.playerCount;
      st.roles = { ...board.roles };
      render();
    },
    get valid() { return summarizeBoard(st.roles, st.playerCount).valid; },
    set onChange(fn) { onChange = fn; },
  };
}
