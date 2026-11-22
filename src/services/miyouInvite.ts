import { Capacitor, registerPlugin } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { shareNativeFile, usesNativeFileShare } from './nativeFileShare';

const contacts = registerPlugin<{ invite(options: { text: string }): Promise<{ status: 'sent' | 'cancelled' }> }>('NavaContactInvite');
export const canInviteContact = () => Capacitor.getPlatform() === 'ios';
export function inviteText(code: string, zh: boolean) {
  return zh ? `来 NAVA 的「咪友空间」加我为好友，一起陪伴纳瓦咪。我的邀请码：${code}` : `Join me in NAVA’s Miyou Space and care for Nava Mi together. My invite code: ${code}`;
}
export async function inviteContact(code: string, zh: boolean) {
  if (canInviteContact()) return contacts.invite({ text: inviteText(code, zh) });
  await Share.share({ title: zh ? '邀请咪友' : 'Invite a friend', text: inviteText(code, zh) });
  return { status: 'sent' as const };
}
export async function shareMiyouInvite(code: string, zh: boolean) {
  if (usesNativeFileShare()) {
    await shareNativeFile('nava-miyou-invite.png', await createMiyouInviteCard(code, zh), zh ? '咪友空间' : 'Miyou Space');
    return;
  }
  await Share.share({ title: zh ? '咪友空间' : 'Miyou Space', text: inviteText(code, zh) });
}

// Share one PNG attachment. Some system share extensions reject a bare text item.
export async function createMiyouInviteCard(code: string, zh: boolean): Promise<Blob> {
  if (!code.trim()) throw new Error(zh ? '邀请码还未准备好，请稍后重试。' : 'Your invite code is not ready. Please retry.');
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  canvas.width = 1080; canvas.height = 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to prepare invitation image');
  const gradient = ctx.createLinearGradient(0, 0, 1080, 1080);
  gradient.addColorStop(0, '#eee7ff'); gradient.addColorStop(1, '#c8edf1');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, 1080, 1080);
  ctx.textAlign = 'center'; ctx.fillStyle = '#283353';
  ctx.font = '600 36px system-ui'; ctx.fillText('NAVA', 540, 170);
  ctx.font = '700 64px system-ui'; ctx.fillText(zh ? '咪友空间' : 'Miyou Space', 540, 300);
  ctx.font = '32px system-ui'; ctx.fillText(zh ? '一起陪伴纳瓦咪' : 'Care for Nava Mi together', 540, 370);
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(70, 455, 940, 210, 32); ctx.fill();
  ctx.fillStyle = '#283353'; ctx.font = '28px system-ui'; ctx.fillText(zh ? '我的邀请码' : 'My invite code', 540, 515);
  ctx.font = '600 52px monospace'; ctx.fillText(code.trim(), 540, 600, 840);
  ctx.font = '28px system-ui';
  ctx.fillText(zh ? '打开 NAVA → 咪友空间 → 添加好友' : 'Open NAVA → Miyou Space → Add friends', 540, 790, 940);
  ctx.fillText(zh ? '输入邀请码，发送好友请求' : 'Enter this code to send a friend request', 540, 845, 940);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Unable to export invitation image')), 'image/png'));
}
