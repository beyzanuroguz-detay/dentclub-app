import { describe, expect, it } from 'vitest';
import { at } from '../format';
import { demoApi } from './demo';

// Önizleme verisi gerçek API ile aynı kuralları uygulamalı.
describe('önizleme API kuralları', () => {
  const day = '2027-01-04'; // Pazartesi

  it('vardiya dışı randevu reddedilir, acil geçer', async () => {
    const [p] = await demoApi.searchPatients('ayşe');
    await expect(demoApi.createAppointment({ patientId: p.id, doctorId: 'd1', startsAt: at(day, '07:00'), isEmergency: false })).rejects.toThrow('vardiya');
    await expect(demoApi.createAppointment({ patientId: p.id, doctorId: 'd1', startsAt: at(day, '07:00'), isEmergency: true })).resolves.toBeTruthy();
  });

  it('hekim çakışması engellenir', async () => {
    const [p] = await demoApi.searchPatients('mehmet');
    await demoApi.createAppointment({ patientId: p.id, doctorId: 'd2', startsAt: at(day, '12:00'), durationMin: 30, isEmergency: false });
    await expect(demoApi.createAppointment({ patientId: p.id, doctorId: 'd2', startsAt: at(day, '12:15'), isEmergency: false })).rejects.toThrow('başka randevusu');
  });

  it('mükerrer hasta mevcut kaydı döner, kaynak zorunlu', async () => {
    const [p] = await demoApi.searchPatients('zeynep');
    await expect(demoApi.quickPatient({ firstName: 'Yeni', lastName: 'Kişi', phone: '5551112233', source: '' as never })).rejects.toThrow();
    await expect(demoApi.quickPatient({ firstName: p.firstName, lastName: p.lastName, phone: p.phone, source: 'KAPIDAN' })).rejects.toMatchObject({ status: 409, existing: { id: p.id } });
  });

  it('iptal nedeni zorunlu, tamamlanan randevu geri alınamaz', async () => {
    const [p] = await demoApi.searchPatients('emre');
    const a = await demoApi.createAppointment({ patientId: p.id, doctorId: 'd1', startsAt: at(day, '15:00'), durationMin: 20, isEmergency: false });
    await expect(demoApi.changeStatus(a.id, 'IPTAL')).rejects.toThrow('İptal nedeni');
    await demoApi.changeStatus(a.id, 'GELDI');
    await demoApi.changeStatus(a.id, 'ODADA');
    await demoApi.changeStatus(a.id, 'TAMAMLANDI');
    await expect(demoApi.changeStatus(a.id, 'PLANLANDI')).rejects.toThrow();
  });
});

describe('önizleme hasta kuralları (DENT-6)', () => {
  it('kimliksiz, çocukta velisiz kayıt reddedilir; asistan kurum göremez', async () => {
    await demoApi.login('asistan@demo.local', '');
    const base = { firstName: 'Deneme', lastName: 'Hasta', phone: '5551112233', source: 'KAPIDAN' as const };
    await expect(demoApi.createPatient(base)).rejects.toMatchObject({ status: 400 });
    const kid = await demoApi.createPatient({ ...base, nationalId: '10000000146', birthDate: '2019-01-01' }).catch((e) => e);
    expect(kid.fields.map((f: { field: string }) => f.field)).toContain('guardianName');
    await expect(demoApi.institutions()).rejects.toMatchObject({ status: 403 });
    const p = await demoApi.createPatient({ ...base, nationalId: '10000000146' });
    expect(p.institution).toBeNull();
    expect(p.kvkk).toBeNull();
    const signed = await demoApi.kvkkConsent(p.id, { signature: 'data:image/png;base64,AA==', marketingConsent: false });
    expect(signed.kvkk?.by).toBe('Selin Koç');
    const list = await demoApi.listPatients({ q: 'Deneme', page: 1, filter: 'hepsi' });
    expect(list.items[0]).toMatchObject({ id: p.id, kvkk: true });
  });
});

describe('önizleme kullanıcı yönetimi (DENT-40)', () => {
  it('Nazlı yönetici; asistan kullanıcıları göremez; son yönetici korunur', async () => {
    await demoApi.login('asistan@demo.local', '');
    await expect(demoApi.users()).rejects.toMatchObject({ status: 403 });
    const nazli = await demoApi.login('nazli@demo.local', '');
    expect(nazli.role).toBe('YONETICI');
    const list = await demoApi.users();
    const bersu = list.find((u) => u.email === 'bersu@demo.local')!;
    await expect(demoApi.updateUser(nazli.id, { ...list.find((u) => u.id === nazli.id)!, role: 'HEKIM' })).rejects.toMatchObject({ status: 400 });
    const u = await demoApi.createUser({ fullName: 'Dt. Deneme', email: 'deneme@dentclub.local', role: 'HEKIM', active: true, shifts: [{ weekday: 2, startsAt: '10:00', endsAt: '14:00' }], password: 'Ilk-sifre-1' });
    expect((await demoApi.meta()).doctors.some((d) => d.id === u.id)).toBe(true);
    await demoApi.updateUser(bersu.id, { ...bersu, role: 'HEKIM' });
    expect((await demoApi.users()).find((x) => x.id === bersu.id)!.role).toBe('HEKIM');
  });
});

describe('önizleme anamnez (DENT-7)', () => {
  it('yeni sürüm, kritik uyarı, yalnız hekim gerekçeyle geçer', async () => {
    await demoApi.login('asistan@demo.local', '');
    const before = await demoApi.anamnesis('h2');
    expect(before.due).toBe(true);
    const v = await demoApi.saveAnamnesis('h2', { ...before.current?.data ?? (await import('@dentclub/shared')).EMPTY_ANAMNESIS, allergies: ['LATEKS'] });
    expect(v.current?.critical).toEqual(['Lateks (eldiven) alerjisi']);
    expect((await demoApi.getPatient('h2')).alerts).toEqual(['Lateks (eldiven) alerjisi']);
    await expect(demoApi.overrideAlert('h2', 'deneme gerekçe')).rejects.toMatchObject({ status: 403 });
    await demoApi.login('gece@demo.local', '');
    expect((await demoApi.overrideAlert('h2', 'Nitril eldiven kullanılacak')).overriddenToday?.by).toBe('Dt. Gece');
  });
});

describe('önizleme muayene ve şema (DENT-8)', () => {
  it('asistan muayene yazamaz; hekim yazar; FDI doğrulanır; kapatılan kayıt geçmişte kalır', async () => {
    await demoApi.login('asistan@demo.local', '');
    await expect(demoApi.createExamination('h1', { complaint: 'Ağrı', findings: 'Çürük', records: [] })).rejects.toMatchObject({ status: 403 });
    await demoApi.login('nazli@demo.local', '');
    await expect(demoApi.createExamination('h1', { complaint: 'Ağrı', findings: 'Çürük', records: [{ tooth: 19, kind: 'MEVCUT', status: 'CURUK' }] })).rejects.toMatchObject({ status: 400 });
    const e = await demoApi.createExamination('h1', { complaint: 'Ağrı', findings: 'Çürük', records: [{ tooth: 21, kind: 'MEVCUT', status: 'CURUK', surfaces: ['M'], material: 'yok' }] });
    expect(e.records[0]).toMatchObject({ tooth: 21, surfaces: ['M'], material: null });
    await demoApi.closeToothRecord(e.records[0].id);
    expect((await demoApi.chart('h1')).records.some((r) => r.tooth === 21)).toBe(false);
    expect((await demoApi.toothHistory('h1', 21))[0].closedAt).not.toBeNull();
    expect((await demoApi.images('h3', 36)).length).toBe(2);
  });
});

describe('önizleme: tedavi planı (DENT-9)', () => {
  it('gece hekimi plan yazar ama indirim veremez; onaylı plan revize edilince yeni sürüm', async () => {
    await demoApi.login('gece@demo.local', 'demo');
    const prices = await demoApi.priceList();
    const dolgu = prices.find((p) => p.name === 'Kompozit dolgu')!;
    const input = { title: '11 dolgu', options: [{ label: 'A', title: 'Dolgu', items: [{ tooth: 11, priceItemId: dolgu.id }] }], discountType: 'YOK' as const, discountValue: 0 };
    await expect(demoApi.createPlan('h1', { ...input, discountType: 'YUZDE', discountValue: 10 })).rejects.toMatchObject({ status: 403 });
    await expect(demoApi.createPlan('h1', { ...input, options: [{ label: 'A', title: 'Dolgu', items: [{ priceItemId: dolgu.id }] }] })).rejects.toThrow('diş seçilmeli');
    const p = await demoApi.createPlan('h1', input);
    expect(p.options[0].totalKurus).toBe(dolgu.priceKurus);
    await expect(demoApi.rejectPlan(p.id, '' as never)).rejects.toThrow();
    const ok = await demoApi.approvePlan(p.id, p.options[0].id);
    expect(ok.status).toBe('ONAYLANDI');
    const v2 = await demoApi.updatePlan(p.id, { ...input, title: '11 dolgu (revize)' });
    expect(v2.version).toBe(2);
    expect(v2.versions.map((v) => v.status)).toEqual(['TEKLIF', 'REVIZE']);
    const r = await demoApi.rejectPlan(v2.id, 'FIYAT');
    expect((await demoApi.campaignPlans()).some((x) => x.id === r.id)).toBe(true);
  });
});

describe('önizleme: onam (DENT-10)', () => {
  it('onaylı plandaki işlem için onam eksik görünür, imzalanınca kapanır; çocukta veli imzalar', async () => {
    await demoApi.login('asistan@demo.local', '');
    const st = await demoApi.consentStatus('h0');
    expect(st.general).toBe(false);
    const m = st.missing.find((x) => x.tooth === 47 && x.name === 'İmplant')!;
    expect(m.templateTitle).toContain('İmplant');
    const sig = 'data:image/png;base64,AAAA';
    await expect(demoApi.signConsent('h0', { templateId: m.templateId!, planItemIds: [], signerName: 'Ad Soyad', signerRelation: 'HASTA', signature: sig })).rejects.toThrow('en az bir');
    await demoApi.signConsent('h0', { templateId: m.templateId!, planItemIds: [m.planItemId], signerName: 'Ad Soyad', signerRelation: 'HASTA', signature: sig });
    expect((await demoApi.consentStatus('h0')).missing.some((x) => x.planItemId === m.planItemId)).toBe(false);
    await expect(demoApi.signConsent('h7', { templateId: 't0', planItemIds: [], signerName: 'Çocuk', signerRelation: 'HASTA', signature: sig })).rejects.toThrow('veli');
  });
});

describe('önizleme: seans (DENT-11)', () => {
  it('asistan girer (onam uyarısı), hekim onaylar; gecikmiş aşama listelenir', async () => {
    await demoApi.login('asistan@demo.local', '');
    const pr = await demoApi.progress('h3');
    expect(pr.items).toHaveLength(0); // h3 planı teklif aşamasında
    const h0 = await demoApi.progress('h0');
    const kron = h0.items.find((i) => i.stage === 2)!;
    expect(h0.items.find((i) => i.stage === 1)!.completed).toBe(true);
    expect(h0.delay?.stage).toBe(2);
    expect((await demoApi.delayedTreatments()).some((d) => d.patient.id === 'h0')).toBe(true);
    const input = { doctorId: 'd2', date: '2026-12-07', items: [{ planItemId: kron.planItemId, completed: true, lot: 'L1' }] };
    await expect(demoApi.createSession('h0', input)).rejects.toMatchObject({ status: 409 });
    await expect(demoApi.createSession('h0', { ...input, ackMissingConsent: true, approve: true })).rejects.toMatchObject({ status: 403 });
    const s = await demoApi.createSession('h0', { ...input, ackMissingConsent: true });
    expect(s.status).toBe('BEKLIYOR');
    expect((await demoApi.sessions('h0')).every((x) => x.satisfactionNote === undefined)).toBe(true);
    await demoApi.login('nazli@demo.local', '');
    await demoApi.approveSession(s.id, 'Memnun');
    expect((await demoApi.progress('h0')).delay).toBeNull();
  });
});

describe('önizleme laboratuvar (DENT-15)', () => {
  it('geciken iş uyarıda görünür, akış ve yetki kuralları API ile aynı', async () => {
    await demoApi.login('asistan@demo.local', '');
    const late = await demoApi.labAlerts();
    expect(late.some((o) => o.no === 1001 && o.lateDays === 2)).toBe(true);
    const o = (await demoApi.labOrders({ view: 'acik' })).find((x) => x.status === 'HAZIRLANIYOR')!;
    await expect(demoApi.updateLabOrder(o.id, { labId: 'l0' })).rejects.toMatchObject({ status: 403 });
    await expect(demoApi.setLabStatus(o.id, { status: 'TAKILDI' })).rejects.toMatchObject({ status: 409 });
    const sent = await demoApi.setLabStatus(o.id, { status: 'LABDA' });
    expect(sent.events.at(-1)?.status).toBe('LABDA');
    const g = (await demoApi.labOrders({ view: 'hepsi' })).find((x) => x.status === 'GELDI')!;
    await expect(demoApi.setLabStatus(g.id, { status: 'LABDA' })).rejects.toMatchObject({ status: 400 });
  });

  it('stok: okutulan seri seansta düşer, ÜTS izlemede hastası görünür; SKT geçmiş lot kullanılamaz', async () => {
    await demoApi.login('nazli@demo.local', '');
    const lot = (await demoApi.stockLots()).find((l) => l.serialNo === 'SN-1001')!;
    const item = (await demoApi.progress('h0')).items[0];
    const s = await demoApi.createSession('h0', { doctorId: 'd2', date: '2026-12-08', ackMissingConsent: true, items: [{ planItemId: item.planItemId, completed: false, lot: lot.barcode }] });
    expect(s.items[0]).toMatchObject({ lot: 'SN-1001', stockLotId: lot.id });
    expect((await demoApi.stockLots()).some((l) => l.id === lot.id)).toBe(false);
    const trace = await demoApi.stockMoves({ code: 'sn-1001' });
    expect(trace[0]).toMatchObject({ type: 'KULLANIM', patient: { id: 'h0' } });
    await expect(demoApi.createSession('h0', { doctorId: 'd2', date: '2026-12-08', ackMissingConsent: true, items: [{ planItemId: item.planItemId, completed: false, stockLotId: lot.id }] })).rejects.toMatchObject({ status: 409 });
    const greft = (await demoApi.stockItems()).find((i) => i.kind === 'GREFT')!;
    expect(greft.lots.some((l) => l.expiry === 'GECTI')).toBe(true);
    await expect(demoApi.receiveStock(greft.id, { qty: 1, lotNo: 'X' })).rejects.toMatchObject({ status: 400 });
  });
});

describe('hasta portalı (DENT-20)', () => {
  it('kodla girer, fiyatsız planı görür, onam imzalar, talep personele düşer', async () => {
    await expect(demoApi.portalHome()).rejects.toMatchObject({ status: 401 });
    await expect(demoApi.portalVerify('05321112233', '000000')).rejects.toMatchObject({ status: 400 });
    await demoApi.portalVerify('05321112233', '123456');
    const home = await demoApi.portalHome();
    expect(home.appointments.some((a) => a.canAnswer)).toBe(true);
    expect(JSON.stringify(await demoApi.portalPlans())).not.toMatch(/Kurus/);
    const c = await demoApi.portalConsents();
    const t = c.pending[0];
    const after = await demoApi.portalSignConsent({ templateId: t.templateId, planItemIds: [], signerName: 'Ad Soyad', signerRelation: 'HASTA', signature: 'data:image/png;base64,AA==' });
    expect(after.pending.find((x) => x.templateId === t.templateId)).toBeUndefined();
    await expect(demoApi.portalSignConsent({ templateId: t.templateId, planItemIds: [], signerName: 'Ad Soyad', signerRelation: 'HASTA', signature: 'x' })).rejects.toMatchObject({ status: 403 });
    await expect(demoApi.publicRequest({ procedureTypeId: null, preferredDate: '2000-01-01', part: 'SABAH', note: '' })).rejects.toMatchObject({ status: 400 });
    const r = await demoApi.portalRequest({ procedureTypeId: null, preferredDate: home.appointments[0].startsAt.slice(0, 10), part: 'SABAH', note: '' });
    expect(r.status).toBe('BEKLIYOR');
    demoApi.portalLogout();
  });
});
