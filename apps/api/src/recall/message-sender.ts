import { Injectable } from '@nestjs/common';
import type { ChannelSettings } from '@dentclub/shared';

/**
 * SMS / WhatsApp gönderimi (DENT-17). Sağlayıcı .env ile seçilir; giriş bilgileri yalnız sunucudadır.
 * MESSAGE_DRIVER=kayit → mesaj gönderilmez, yalnız kaydedilir (geliştirme/test).
 * MESSAGE_DRIVER=canli → SMS: Netgsm (NETGSM_USER, NETGSM_PASS), WhatsApp: Meta Cloud API (WHATSAPP_TOKEN, WHATSAPP_PHONE_ID).
 */
@Injectable()
export class MessageSender {
  /** Gerçek gönderim açık mı (MESSAGE_DRIVER=canli)? kayit modunda mesaj gitmez. */
  get live(): boolean {
    return process.env.MESSAGE_DRIVER === 'canli';
  }

  async send(channel: 'SMS' | 'WHATSAPP', phone: string, body: string, settings: ChannelSettings): Promise<void> {
    const driver = process.env.MESSAGE_DRIVER ?? '';
    if (driver === 'kayit') return;
    if (driver !== 'canli') throw new Error('Mesaj sağlayıcısı tanımlı değil (MESSAGE_DRIVER).');
    const to = `90${phone.replace(/\D/g, '').replace(/^90/, '').replace(/^0/, '')}`;
    if (channel === 'SMS') {
      const { NETGSM_USER: user, NETGSM_PASS: pass } = process.env;
      if (!user || !pass) throw new Error('Netgsm bilgileri tanımlı değil.');
      const q = new URLSearchParams({ usercode: user, password: pass, gsmno: to, message: body, msgheader: settings.sms.sender, dil: 'TR' });
      const res = await fetch(`https://api.netgsm.com.tr/sms/send/get?${q}`);
      const text = (await res.text()).trim();
      if (!res.ok || !/^0[02]\b/.test(text)) throw new Error(`SMS gönderilemedi (${text.slice(0, 40) || res.status}).`);
      return;
    }
    const { WHATSAPP_TOKEN: token, WHATSAPP_PHONE_ID: phoneId } = process.env;
    if (!token || !phoneId) throw new Error('WhatsApp bilgileri tanımlı değil.');
    const res = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body, preview_url: true } }),
    });
    if (!res.ok) throw new Error(`WhatsApp gönderilemedi (${res.status}).`);
  }
}
