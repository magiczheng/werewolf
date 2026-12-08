import { AVATAR_SIZE } from '../../shared/avatar.js';

declare const wx: Pick<Uni, 'createOffscreenCanvas' | 'arrayBufferToBase64'>;

export async function readAvatarPixels(path: string) {
  if (typeof wx.createOffscreenCanvas !== 'function') throw new Error('请升级微信后重新选择头像');
  const size = AVATAR_SIZE;
  const canvas = wx.createOffscreenCanvas({ type: '2d', width: size, height: size });
  const context = canvas.getContext('2d');
  const photo = canvas.createImage();
  await new Promise<void>((resolve, reject) => {
    const unreadable = () => reject(new Error('无法读取头像，请重新选择'));
    const timeout = setTimeout(unreadable, 8000);
    photo.onload = () => { clearTimeout(timeout); resolve(); };
    photo.onerror = () => { clearTimeout(timeout); unreadable(); };
    photo.src = path;
  });
  const side = Math.min(photo.width, photo.height);
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size, size);
  context.drawImage(photo, (photo.width - side) / 2, (photo.height - side) / 2, side, side, 0, 0, size, size);
  const { data } = context.getImageData(0, 0, size, size);
  const rgb = new Uint8Array(size * size * 3);
  for (let src = 0, dest = 0; dest < rgb.length; src += 4, dest += 3) {
    rgb[dest] = data[src];
    rgb[dest + 1] = data[src + 1];
    rgb[dest + 2] = data[src + 2];
  }
  return wx.arrayBufferToBase64(rgb.buffer);
}
