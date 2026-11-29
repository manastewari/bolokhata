import React, { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SvgXml } from 'react-native-svg';
import { MicButton } from '@/components/MicButton';
import { BillChecklist, CheckItem } from '@/components/BillChecklist';
import { CustomerPicker, PickedCustomer } from '@/components/CustomerPicker';
import { Avatar, Badge, Button, Card, Chip, ErrorText, Input } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { C, R, T } from '@/lib/theme';
import { useT } from '@/lib/i18n';
import { useAuth } from '@/lib/auth';
import { speak, TurnResponse, useVoiceCapture, voiceTurn } from '@/lib/voice';
import { api, IS_DEMO } from '@/lib/api';
import { fmtDate, maskPhone, rupees } from '@/lib/format';

type Msg = { who: 'me' | 'bot'; text: string };
type BillView = { items: CheckItem[]; total_paise: number; items_complete: boolean; questions: string[] };

// Problems settled by the "Add to account" / "Pay now" buttons rather than by voice
const BILL_LEVEL = ['ask_kind', 'credit_needs_customer', 'new_customer_phone', 'ambiguous_customer', 'overpay'];

const SAMPLES = [
  '2 kilo chawal 60 rupaye kilo, 1 litre tel 180, 3 Maggi 14 each',
  'aur 2 packet Parle-G 10 rupaye wala',
  'Lakshmi ke khate mein daal do',
  'How much does Suresh owe me?',
  'Suresh ne 300 rupaye diye',
  'bijli bill 1200 rupaye diya',
];

function toView(bill: any, pending: any[] | undefined, questions: string[] | undefined): BillView {
  const qs = (pending || []).map((p, i) => (BILL_LEVEL.includes(p.code) ? null : questions?.[i])).filter(Boolean) as string[];
  return { items: bill.items, total_paise: bill.total_paise, items_complete: !!bill.items_complete, questions: qs };
}

export default function Bolo() {
  const { t, lang } = useT();
  const { shop } = useAuth();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [session, setSession] = useState<any>({});
  const [bill, setBill] = useState<BillView | null>(null);
  const [actionCard, setActionCard] = useState<TurnResponse | null>(null); // payment / expense confirmations
  const [saved, setSaved] = useState<TurnResponse | null>(null);
  const [mode, setMode] = useState<'pay' | 'account' | null>(null);
  const [method, setMethod] = useState<'cash' | 'upi'>('cash');
  const [qr, setQr] = useState<{ svg: string | null; upi_id?: string; error?: string } | null>(null);
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(true);
  const [account, setAccount] = useState<PickedCustomer | null>(null);
  const [paidNow, setPaidNow] = useState('');
  const [picker, setPicker] = useState(false);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const [autoListen, setAutoListen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const undo = useRef<{ session: any; bill: BillView | null; msgs: Msg[]; mode: any } | null>(null);
  const startRef = useRef<() => void>(() => {});

  const draft = session.draft;
  const scrollEnd = () => setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 80);

  const reset = () => {
    setSession({}); setBill(null); setMsgs([]); setActionCard(null); setSaved(null); setMode(null);
    setAccount(null); setPaidNow(''); setPhone(''); setQr(null); setErr(null);
  };

  /** One spoken (or typed) utterance → Wispr text → server turn */
  const handle = useCallback(async (text: string) => {
    setErr(null);
    undo.current = { session, bill, msgs, mode };
    setMsgs((m) => [...m, { who: 'me', text }]);
    setBusy(true);
    try {
      const r = await voiceTurn(text, session, lang);
      setMsgs((m) => [...m, { who: 'bot', text: r.reply }]);
      if (r.stage === 'saved' || r.stage === 'done') undo.current = null; // already stored – cannot undo by re-speaking
      setSession(r.session || {});
      if (r.stage === 'saved') { setSaved(r); setBill(null); setMode(null); }
      else if (r.bill && r.session?.draft) {
        setSaved(null);
        setBill(toView(r.bill, r.session.pending, r.questions));
        // Voice can also pick the action: "Ramesh ke khate mein" / "UPI se diya"
        const d = r.session.draft;
        if (d.kind === 'credit' && d.customer?.name) {
          setMode('account');
          setAccount(d.customer.id || d.customer.phone ? d.customer : null);
          if (!d.customer.id && !d.customer.phone) setPicker(true);
        } else if (d.kind === 'walkin' && d.payment_method) { setMode('pay'); setMethod(d.payment_method); }
      }
      setActionCard(r.stage === 'confirm_action' ? r : null);
      if (r.intent === 'find_customer' && r.customer_id) router.push(`/customer/${r.customer_id}`);
      if (r.navigate === 'Pending') router.push('/pending');
      const again = autoListen && (r.stage === 'clarify' || r.stage === 'confirm' || r.stage === 'confirm_action');
      speak(r.reply, lang, again ? () => startRef.current() : undefined);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
      scrollEnd();
    }
  }, [session, lang, autoListen, bill, msgs, mode]);

  /** Mis-heard? Undo the last utterance and let the shopkeeper correct the words */
  const fixLast = (text: string) => {
    const u = undo.current;
    if (u) { setSession(u.session); setBill(u.bill); setMsgs(u.msgs); setMode(u.mode); setSaved(null); setActionCard(null); undo.current = null; }
    setTyped(text); setTyping(true);
  };

  const voice = useVoiceCapture(handle, { languages: shop?.languages });
  startRef.current = voice.start;

  // Utterances handed over from other screens (dashboard mic)
  const params = useLocalSearchParams<{ q?: string; k?: string }>();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (params.q && params.k && handled.current !== params.k) { handled.current = params.k; handle(String(params.q)); }
  }, [params.q, params.k, handle]);

  /** Re-price after a checklist change (tick/untick/edit/remove) */
  const recompute = async (nextDraft: any) => {
    try {
      const p = await api('/bills/preview', { body: { draft: nextDraft, lang } });
      setSession((s: any) => ({ ...s, draft: nextDraft, pending: p.problems }));
      if (!nextDraft.items.length) { setBill(null); return; }
      setBill(toView(p, p.problems, p.questions));
    } catch (e: any) { setErr(e.message); }
  };
  const editItems = (fn: (items: any[]) => any[]) => draft && recompute({ ...draft, items: fn(draft.items.map((x: any) => ({ ...x }))) });

  // UPI QR so the customer pays BEFORE the bill is saved as PAID
  useEffect(() => {
    if (mode !== 'pay' || method !== 'upi' || !bill?.total_paise) { setQr(null); return; }
    api('/bills/upi-qr', { body: { amount_paise: bill.total_paise } }).then(setQr).catch(() => setQr(null));
  }, [mode, method, bill?.total_paise]);

  const save = async (finalDraft: any, walkinConsent = false) => {
    setBusy(true); setErr(null);
    try {
      const r = await api<TurnResponse>('/bills', { body: { draft: finalDraft, lang, walkin_consent: walkinConsent, transcript: session.transcript } });
      if (r.stage === 'saved') {
        setSaved(r); setBill(null); setMode(null); setSession({}); setAccount(null); setPaidNow(''); setPhone(''); undo.current = null;
        setMsgs((m) => [...m, { who: 'bot', text: r.reply }]);
        speak(r.reply, lang);
      } else {
        setErr(r.questions?.[0] || r.reply);
      }
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); scrollEnd(); }
  };

  const payNow = () => {
    const digits = phone.replace(/\D/g, '');
    save({
      ...draft, kind: 'walkin', payment_method: method,
      customer: draft.customer?.id ? draft.customer : draft.customer?.name ? { name: draft.customer.name } : null,
      walkin_phone: digits.length >= 10 ? digits.slice(-10) : draft.walkin_phone || null,
    }, consent && digits.length >= 10);
  };
  const addToAccount = () => {
    if (!account) { setPicker(true); return; }
    save({ ...draft, kind: 'credit', customer: account, paid_now: paidNow ? Number(paidNow) : null });
  };

  const micLabel = voice.state === 'recording' ? t('listening') : voice.state === 'processing' || busy ? t('thinking') : bill ? 'Tap to add more items' : t('tapToSpeak');
  const visibleMsgs = showAll ? msgs : msgs.slice(-2);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8 }}>
          <Text style={[T.h2, { flex: 1 }]}>{t('bolo')}</Text>
          {(msgs.length > 0 || bill || saved) && <Pressable onPress={reset} style={{ padding: 8 }}><Text style={{ color: C.brandDark, fontWeight: '700' }}>{t('newBill')}</Text></Pressable>}
        </View>

        <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
          {msgs.length === 0 && !bill && !saved && (
            <Card>
              <Text style={[T.body, { color: C.sub, lineHeight: 24 }]}>
                Speak the items one after another. Each one is written down and added to the bill checklist. Then add the bill to a customer's account or take payment now.
              </Text>
              {IS_DEMO && (
                <View style={{ gap: 8, marginTop: 4 }}>
                  <Text style={[T.small, { fontWeight: '700' }]}>Try a sample (tap to send):</Text>
                  {SAMPLES.map((s) => (
                    <Pressable key={s} onPress={() => handle(s)} style={{ backgroundColor: C.brandSoft, borderRadius: R.md, padding: 10 }}>
                      <Text style={{ color: C.brandDark, fontWeight: '600' }}>“{s}”</Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </Card>
          )}

          {/* What Wispr Flow heard + BoloKhata's reply */}
          {msgs.length > 2 && (
            <Pressable onPress={() => setShowAll((v) => !v)}><Text style={[T.small, { textAlign: 'center' }]}>{showAll ? 'Hide earlier' : `Show earlier (${msgs.length - 2})`}</Text></Pressable>
          )}
          {visibleMsgs.map((m, i) => (
            <View key={i} style={{ alignSelf: m.who === 'me' ? 'flex-end' : 'flex-start', maxWidth: '88%', backgroundColor: m.who === 'me' ? C.brand : '#fff', padding: 12, borderRadius: R.lg, borderBottomRightRadius: m.who === 'me' ? 4 : R.lg, borderBottomLeftRadius: m.who === 'bot' ? 4 : R.lg }}>
              {m.who === 'me' && <Text style={{ color: '#CCFBF1', fontSize: 11, fontWeight: '700', marginBottom: 2 }}>🎙 HEARD</Text>}
              <Text style={{ color: m.who === 'me' ? '#fff' : C.ink, fontSize: 16, lineHeight: 22 }}>{m.text}</Text>
              {m.who === 'me' && i === visibleMsgs.length - 2 && undo.current && !busy && (
                <Pressable onPress={() => fixLast(m.text)} style={{ marginTop: 6, alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.2)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
                  <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>✎ Wrong? Fix it</Text>
                </Pressable>
              )}
            </View>
          ))}

          {/* The bill as a checklist */}
          {bill && draft && (
            <BillChecklist
              items={bill.items} total={bill.total_paise} questions={bill.questions} customerName={draft.customer?.name}
              onToggle={(i) => editItems((it) => { it[i].excluded = !it[i].excluded; return it; })}
              onEdit={(i, v) => editItems((it) => { Object.assign(it[i], { quantity: v.quantity, unit_price: v.unit_price, line_total: null, price_basis: 'per_unit' }); return it; })}
              onRemove={(i) => editItems((it) => it.filter((_, k) => k !== i))}
            />
          )}

          {/* Two ways to finish */}
          {bill && draft && (
            <>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <ActionTile active={mode === 'account'} disabled={!bill.items_complete} icon="users" title="Add to account" sub="Udhaar · due in 7 days" onPress={() => { setMode('account'); if (!account) setPicker(true); }} />
                <ActionTile active={mode === 'pay'} disabled={!bill.items_complete} icon="rupee" title="Pay now" sub="Cash or UPI" onPress={() => setMode('pay')} />
              </View>
              {!bill.items_complete && <Text style={[T.small, { textAlign: 'center' }]}>Answer the question above (or tap an item to fix it) to continue.</Text>}

              {mode === 'account' && bill.items_complete && (
                <Card>
                  {account ? (
                    <Pressable onPress={() => setPicker(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      <Avatar name={account.name} />
                      <View style={{ flex: 1 }}>
                        <Text style={T.h3}>{account.name}{account.id ? '' : '  (new)'}</Text>
                        <Text style={T.small}>{maskPhone(account.phone)} · change</Text>
                      </View>
                      <Icon name="chevron" color={C.sub} />
                    </Pressable>
                  ) : (
                    <Button title="Choose customer" icon="users" kind="secondary" onPress={() => setPicker(true)} />
                  )}
                  <Input label="Paid anything now? (optional)" value={paidNow} onChangeText={setPaidNow} keyboardType="decimal-pad" placeholder="₹0" />
                  <Button big title={account ? `Add ${rupees(bill.total_paise - Math.round((Number(paidNow) || 0) * 100))} to ${account.name.split(' ')[0]}'s account` : 'Choose a customer first'}
                    icon="check" disabled={!account} loading={busy} onPress={addToAccount} />
                </Card>
              )}

              {mode === 'pay' && bill.items_complete && (
                <Card>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Chip label={`💵 ${t('cash')}`} active={method === 'cash'} onPress={() => setMethod('cash')} />
                    <Chip label="📱 UPI" active={method === 'upi'} onPress={() => setMethod('upi')} />
                  </View>
                  {method === 'upi' && (
                    qr?.svg ? (
                      <View style={{ alignItems: 'center', gap: 6 }}>
                        <SvgXml xml={qr.svg} width={180} height={180} />
                        <Text style={T.small}>Customer scans to pay {rupees(bill.total_paise)} · {qr.upi_id}</Text>
                      </View>
                    ) : <Text style={[T.small, { color: C.warn }]}>{qr?.error || 'Loading QR…'}</Text>
                  )}
                  <Input label={t('receiptPhone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={14} placeholder="98xxxxxxxx" />
                  {phone.length > 0 && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <Switch value={consent} onValueChange={setConsent} trackColor={{ true: C.brand }} />
                      <Text style={[T.small, { flex: 1 }]}>{t('consentReceipt')}</Text>
                    </View>
                  )}
                  <Button big icon="check" loading={busy} onPress={payNow}
                    title={`${method === 'upi' ? 'UPI' : 'Cash'} ${rupees(bill.total_paise)} received · Save`} />
                </Card>
              )}
            </>
          )}

          {actionCard?.action && (
            <Card>
              <Text style={T.h3}>{actionCard.action.type === 'record_payment' ? t('recordPayment') : actionCard.action.type === 'add_expense' ? t('addExpense') : t('addCustomer')}</Text>
              <Text style={T.body}>{actionCard.reply.split('. ')[0]}</Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button title={t('cancel')} kind="ghost" onPress={() => handle('cancel')} style={{ flex: 1 }} />
                <Button title={t('save')} icon="check" loading={busy} onPress={() => handle('confirm')} style={{ flex: 2 }} />
              </View>
            </Card>
          )}

          {saved?.saved_bill && (
            <Card style={{ borderWidth: 2, borderColor: C.ok }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={T.h3}>✅ {t('billNo')} {saved.saved_bill.bill_no}</Text>
                <Badge status={saved.saved_bill.status} label={t(('status_' + saved.saved_bill.status) as any)} />
              </View>
              <Text style={[T.h1, T.money]}>{rupees(saved.saved_bill.total_paise)}</Text>
              <Text style={T.small}>
                {saved.saved_bill.customer_name || saved.saved_bill.walkin_name || t('walkin')}
                {saved.saved_bill.due_date ? ` · ${t('due')} ${fmtDate(saved.saved_bill.due_date)}` : ''}
              </Text>
              {(saved as any).receipt ? (
                <Text style={T.small}>🧾 Receipt: {String((saved as any).receipt.channel).toUpperCase()} · {(saved as any).receipt.status === 'simulated' ? t('simulated') : (saved as any).receipt.status === 'skipped_no_consent' ? 'not sent (no consent)' : (saved as any).receipt.status}</Text>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button title={t('openBill')} kind="secondary" onPress={() => router.push(`/bill/${saved.saved_bill.id}`)} style={{ flex: 1 }} />
                <Button title={t('newBill')} icon="plus" onPress={reset} style={{ flex: 1 }} />
              </View>
            </Card>
          )}

          {voice.state === 'recording' && (
            <View style={{ alignSelf: 'flex-end', maxWidth: '88%', backgroundColor: C.brandSoft, padding: 12, borderRadius: R.lg, borderWidth: 1, borderColor: C.brand, borderStyle: 'dashed' }}>
              <Text style={{ color: C.brandDark, fontSize: 11, fontWeight: '700' }}>🎙 LISTENING…</Text>
              <Text style={{ color: C.brandDark, fontSize: 16 }}>{voice.partial || '…'}</Text>
            </View>
          )}
          <ErrorText text={voice.error === 'MIC_DENIED' ? t('micDenied') : voice.error || err} />
        </ScrollView>

        <View style={{ borderTopWidth: 1, borderTopColor: C.line, backgroundColor: '#fff', paddingBottom: 8 }}>
          {typing ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 12, paddingLeft: 12, paddingRight: 4 }}>
              <TextInput
                value={typed} onChangeText={setTyped} autoFocus={!IS_DEMO} placeholder={t('typeInstead')} placeholderTextColor="#A8A29E"
                style={{ flex: 1, minWidth: 0, fontSize: 17, borderWidth: 1, borderColor: C.line, borderRadius: R.md, paddingHorizontal: 14, paddingVertical: 12 }}
                onSubmitEditing={() => { if (typed.trim()) { handle(typed.trim()); setTyped(''); } }} returnKeyType="send"
              />
              <Pressable onPress={() => { if (typed.trim()) { handle(typed.trim()); setTyped(''); } }} style={{ padding: 12, backgroundColor: C.brand, borderRadius: R.md }}><Icon name="send" color="#fff" size={20} /></Pressable>
              <Pressable onPress={() => setTyping(false)} style={{ padding: 8 }}><Icon name="mic" color={C.brand} /></Pressable>
            </View>
          ) : (
            <View style={{ alignItems: 'center', paddingTop: 4 }}>
              <MicButton state={busy && voice.state === 'idle' ? 'processing' : voice.state} level={voice.level} onPress={voice.toggle} size={bill ? 76 : 96} label={micLabel} />
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', paddingHorizontal: 16 }}>
                <Pressable onPress={() => setTyping(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8 }}>
                  <Icon name="keyboard" size={20} color={C.sub} /><Text style={T.small}>{t('typeInstead')}</Text>
                </Pressable>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[T.small, { fontSize: 12 }]}>Hands-free</Text>
                  <Switch value={autoListen} onValueChange={setAutoListen} trackColor={{ true: C.brand }} />
                </View>
              </View>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>

      <CustomerPicker
        visible={picker}
        suggested={draft?.customer?.name ? draft.customer : null}
        onClose={() => setPicker(false)}
        onPick={(c) => { setAccount(c); setMode('account'); setPicker(false); scrollEnd(); }}
      />
    </SafeAreaView>
  );
}

function ActionTile({ active, disabled, icon, title, sub, onPress }: { active: boolean; disabled: boolean; icon: 'users' | 'rupee'; title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled}
      style={({ pressed }) => ({ flex: 1, borderRadius: R.lg, padding: 14, gap: 6, backgroundColor: active ? C.brand : '#fff', borderWidth: 2, borderColor: active ? C.brand : C.line, opacity: disabled ? 0.45 : pressed ? 0.85 : 1 })}>
      <Icon name={icon} color={active ? '#fff' : C.brand} size={26} />
      <Text style={{ fontSize: 17, fontWeight: '800', color: active ? '#fff' : C.ink }}>{title}</Text>
      <Text style={{ fontSize: 12.5, color: active ? '#CCFBF1' : C.sub }}>{sub}</Text>
    </Pressable>
  );
}
