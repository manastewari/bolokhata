import { useAuth } from './auth';

export type Lang = 'en' | 'hi' | 'kn' | 'ta';
export const LANGS: { code: Lang; label: string; speech: string }[] = [
  { code: 'en', label: 'English', speech: 'en-IN' },
  { code: 'hi', label: 'हिंदी', speech: 'hi-IN' },
  { code: 'kn', label: 'ಕನ್ನಡ', speech: 'kn-IN' },
  { code: 'ta', label: 'தமிழ்', speech: 'ta-IN' },
];
/** Languages Wispr Flow should expect (ISO 639-1). Several = mixed-language speech. */
export const SPEECH_LANGS = [
  { code: 'hi', label: 'Hindi' }, { code: 'en', label: 'English' }, { code: 'kn', label: 'Kannada' },
  { code: 'ta', label: 'Tamil' }, { code: 'te', label: 'Telugu' }, { code: 'mr', label: 'Marathi' },
  { code: 'bn', label: 'Bengali' }, { code: 'gu', label: 'Gujarati' }, { code: 'ml', label: 'Malayalam' },
  { code: 'pa', label: 'Punjabi' }, { code: 'ur', label: 'Urdu' }, { code: 'or', label: 'Odia' },
];

const en = {
  appName: 'BoloKhata', tagline: 'Speak. Bill. Done.',
  login: 'Log in', register: 'Create account', logout: 'Log out', mobile: 'Mobile number', password: 'Password',
  ownerName: 'Your name', shopName: 'Shop name', address: 'Shop address', upiId: 'UPI ID (for receiving payments)',
  noAccount: 'New shop? Create account', haveAccount: 'Already registered? Log in', server: 'Server address',
  home: 'Home', customers: 'Customers', bolo: 'Bolo', pending: 'Pending', more: 'More',
  transactions: 'Transactions', expenses: 'Expenses', notifications: 'Notifications', settings: 'Settings',
  today: 'Today', week: 'This week', month: 'This month', all: 'All',
  sales: 'Sales', received: 'Received', outstanding: 'Pending credit', overdue: 'Overdue', expense: 'Expenses', net: 'Net',
  bills: 'bills', askAnything: 'Ask: “How much does Suresh owe?”', tapToSpeak: 'Tap to speak', listening: 'Listening… tap to stop',
  thinking: 'Understanding…', typeInstead: 'Type instead', send: 'Send',
  voiceHint: 'Say the items, quantity and price.\ne.g. “2 kilo chawal 60 rupaye kilo, 3 Maggi 14 each, Ramesh ke khate mein”',
  confirmSave: 'Confirm & save', cancel: 'Cancel', total: 'Total', subtotal: 'Subtotal', discount: 'Discount',
  walkin: 'Walk-in', credit: 'Credit (udhaar)', cash: 'Cash', upi: 'UPI', paidNow: 'Paid now',
  receiptPhone: 'Customer mobile for receipt (optional)', consentReceipt: 'Customer agreed to get the receipt by SMS/WhatsApp',
  saved: 'Saved', newBill: 'New bill', billNo: 'Bill', due: 'Due', dueIn: 'Due in {n} days', dueTomorrow: 'Due tomorrow', dueToday: 'Due today', overdueBy: 'Overdue {n} days',
  balance: 'Balance', paid: 'Paid', status_PAID: 'PAID', status_PARTIALLY_PAID: 'PARTIALLY PAID', status_UNPAID: 'UNPAID',
  recordPayment: 'Record payment', amount: 'Amount', save: 'Save', sendReminder: 'Send reminder', sendLink: 'Send payment link',
  resendReceipt: 'Resend receipt', share: 'Share', call: 'Call', whatsapp: 'WhatsApp',
  addCustomer: 'Add customer', name: 'Name', consent: 'Customer agreed to receive SMS/WhatsApp messages', search: 'Search name or number',
  purchases: 'Purchases', payments: 'Payments', noData: 'Nothing here yet', items: 'items',
  addExpense: 'Add expense', description: 'Description', category: 'Category', byCategory: 'By category',
  runReminders: 'Run reminder check now', simulated: 'SIMULATED', simulatedNote: 'Messages and payments are simulated in prototype mode. Add Twilio / Razorpay keys on the server to go live.',
  language: 'App language', speechLanguages: 'Languages you speak (for voice)', receiptChannel: 'Send receipts by', notifyMe: 'Notify me about reminders & payments',
  integrations: 'Integrations', profile: 'Shop profile', topDebtors: 'Who owes you', recent: 'Recent bills', last14: 'Last 14 days',
  micDenied: 'Microphone permission is needed to speak bills.', error: 'Something went wrong', retry: 'Retry',
  pendingSummary: '{amount} pending from {n} customers', dueSoon: 'Due in 2 days', openBill: 'Open bill',
  customerNotFound: 'Customer not found', youSaid: 'You', bolokhata: 'BoloKhata', autoListen: 'Hands-free: listen again after questions',
  scanToPay: 'Customer can scan to pay', payLink: 'Payment link', saleCash: 'Cash sales', saleCredit: 'Credit sales', recovered: 'Old credit recovered',
};
type Dict = typeof en;

const hi: Partial<Dict> = {
  tagline: 'बोलो। बिल बनाओ। हो गया।',
  login: 'लॉग इन', register: 'खाता बनाएं', logout: 'लॉग आउट', mobile: 'मोबाइल नंबर', password: 'पासवर्ड',
  ownerName: 'आपका नाम', shopName: 'दुकान का नाम', address: 'दुकान का पता', upiId: 'UPI ID (पैसे लेने के लिए)',
  noAccount: 'नई दुकान? खाता बनाएं', haveAccount: 'पहले से खाता है? लॉग इन', server: 'सर्वर पता',
  home: 'होम', customers: 'ग्राहक', bolo: 'बोलो', pending: 'बकाया', more: 'और',
  transactions: 'लेन-देन', expenses: 'खर्चे', notifications: 'सूचनाएं', settings: 'सेटिंग्स',
  today: 'आज', week: 'इस हफ़्ते', month: 'इस महीने', all: 'सब',
  sales: 'बिक्री', received: 'मिले', outstanding: 'उधार बाकी', overdue: 'तारीख निकली', expense: 'खर्च', net: 'शुद्ध',
  bills: 'बिल', askAnything: 'पूछें: “रमेश पर कितना बाकी है?”', tapToSpeak: 'बोलने के लिए दबाएं', listening: 'सुन रहा हूँ… रोकने के लिए दबाएं',
  thinking: 'समझ रहा हूँ…', typeInstead: 'टाइप करें', send: 'भेजें',
  voiceHint: 'सामान, मात्रा और दाम बोलिए।\nजैसे “2 किलो चावल 60 रुपये किलो, 3 मैगी 14 वाली, रमेश के खाते में”',
  confirmSave: 'पक्का करें और सेव करें', cancel: 'रद्द करें', total: 'कुल', subtotal: 'जोड़', discount: 'छूट',
  walkin: 'नकद ग्राहक', credit: 'उधार', cash: 'नकद', upi: 'UPI', paidNow: 'अभी दिए',
  receiptPhone: 'रसीद के लिए ग्राहक का मोबाइल (वैकल्पिक)', consentReceipt: 'ग्राहक SMS/WhatsApp पर रसीद लेने को राज़ी है',
  saved: 'सेव हुआ', newBill: 'नया बिल', billNo: 'बिल', due: 'देय', dueIn: '{n} दिन बाकी', dueTomorrow: 'कल देय', dueToday: 'आज देय', overdueBy: '{n} दिन ऊपर',
  balance: 'बाकी', paid: 'दिए', status_PAID: 'भुगतान हुआ', status_PARTIALLY_PAID: 'आंशिक भुगतान', status_UNPAID: 'बकाया',
  recordPayment: 'भुगतान दर्ज करें', amount: 'रकम', save: 'सेव', sendReminder: 'याद दिलाएं', sendLink: 'पेमेंट लिंक भेजें',
  resendReceipt: 'रसीद फिर भेजें', share: 'शेयर', call: 'कॉल', whatsapp: 'WhatsApp',
  addCustomer: 'ग्राहक जोड़ें', name: 'नाम', consent: 'ग्राहक SMS/WhatsApp संदेश लेने को राज़ी है', search: 'नाम या नंबर खोजें',
  purchases: 'खरीदारी', payments: 'भुगतान', noData: 'अभी कुछ नहीं', items: 'सामान',
  addExpense: 'खर्च जोड़ें', description: 'विवरण', category: 'श्रेणी', byCategory: 'श्रेणी अनुसार',
  runReminders: 'अभी रिमाइंडर जांचें', simulated: 'सिम्युलेटेड', simulatedNote: 'प्रोटोटाइप मोड में संदेश और भुगतान सिम्युलेटेड हैं। लाइव करने के लिए सर्वर पर Twilio / Razorpay कुंजी डालें।',
  language: 'ऐप की भाषा', speechLanguages: 'आप कौन सी भाषा बोलते हैं', receiptChannel: 'रसीद भेजें', notifyMe: 'रिमाइंडर और भुगतान की सूचना दें',
  integrations: 'इंटीग्रेशन', profile: 'दुकान प्रोफ़ाइल', topDebtors: 'किस पर कितना बाकी', recent: 'हाल के बिल', last14: 'पिछले 14 दिन',
  micDenied: 'बिल बोलने के लिए माइक की अनुमति चाहिए।', error: 'कुछ गड़बड़ हुई', retry: 'फिर कोशिश करें',
  pendingSummary: '{n} ग्राहकों पर {amount} बाकी', dueSoon: '2 दिन में देय', openBill: 'बिल खोलें',
  customerNotFound: 'ग्राहक नहीं मिला', youSaid: 'आप', autoListen: 'हैंड्स-फ़्री: सवाल के बाद फिर सुनें',
  scanToPay: 'ग्राहक स्कैन करके भुगतान करें', payLink: 'पेमेंट लिंक', saleCash: 'नकद बिक्री', saleCredit: 'उधार बिक्री', recovered: 'पुराना उधार वसूला',
};

const kn: Partial<Dict> = {
  tagline: 'ಹೇಳಿ. ಬಿಲ್. ಮುಗಿಯಿತು.',
  login: 'ಲಾಗಿನ್', register: 'ಖಾತೆ ರಚಿಸಿ', logout: 'ಲಾಗ್ ಔಟ್', mobile: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ', password: 'ಪಾಸ್‌ವರ್ಡ್',
  ownerName: 'ನಿಮ್ಮ ಹೆಸರು', shopName: 'ಅಂಗಡಿ ಹೆಸರು',
  home: 'ಮುಖಪುಟ', customers: 'ಗ್ರಾಹಕರು', bolo: 'ಹೇಳಿ', pending: 'ಬಾಕಿ', more: 'ಇನ್ನಷ್ಟು',
  transactions: 'ವಹಿವಾಟುಗಳು', expenses: 'ಖರ್ಚುಗಳು', notifications: 'ಸೂಚನೆಗಳು', settings: 'ಸೆಟ್ಟಿಂಗ್ಸ್',
  today: 'ಇಂದು', week: 'ಈ ವಾರ', month: 'ಈ ತಿಂಗಳು', all: 'ಎಲ್ಲಾ',
  sales: 'ಮಾರಾಟ', received: 'ಬಂದಿದ್ದು', outstanding: 'ಸಾಲ ಬಾಕಿ', overdue: 'ಅವಧಿ ಮೀರಿದೆ', expense: 'ಖರ್ಚು', net: 'ನಿವ್ವಳ',
  tapToSpeak: 'ಮಾತನಾಡಲು ಒತ್ತಿ', listening: 'ಕೇಳುತ್ತಿದ್ದೇನೆ… ನಿಲ್ಲಿಸಲು ಒತ್ತಿ', thinking: 'ಅರ್ಥಮಾಡಿಕೊಳ್ಳುತ್ತಿದ್ದೇನೆ…',
  confirmSave: 'ಖಚಿತಪಡಿಸಿ ಉಳಿಸಿ', cancel: 'ರದ್ದು', total: 'ಒಟ್ಟು', walkin: 'ನಗದು ಗ್ರಾಹಕ', credit: 'ಸಾಲ', cash: 'ನಗದು',
  balance: 'ಬಾಕಿ', paid: 'ಪಾವತಿ', status_PAID: 'ಪಾವತಿಯಾಗಿದೆ', status_PARTIALLY_PAID: 'ಭಾಗಶಃ ಪಾವತಿ', status_UNPAID: 'ಬಾಕಿ',
  recordPayment: 'ಪಾವತಿ ದಾಖಲಿಸಿ', amount: 'ಮೊತ್ತ', save: 'ಉಳಿಸಿ', sendReminder: 'ನೆನಪಿಸಿ', addCustomer: 'ಗ್ರಾಹಕ ಸೇರಿಸಿ', name: 'ಹೆಸರು',
  addExpense: 'ಖರ್ಚು ಸೇರಿಸಿ', language: 'ಆ್ಯಪ್ ಭಾಷೆ',
};

const ta: Partial<Dict> = {
  tagline: 'பேசு. பில். முடிந்தது.',
  login: 'உள்நுழை', register: 'கணக்கு உருவாக்கு', logout: 'வெளியேறு', mobile: 'மொபைல் எண்', password: 'கடவுச்சொல்',
  ownerName: 'உங்கள் பெயர்', shopName: 'கடை பெயர்',
  home: 'முகப்பு', customers: 'வாடிக்கையாளர்கள்', bolo: 'பேசு', pending: 'நிலுவை', more: 'மேலும்',
  transactions: 'பரிவர்த்தனைகள்', expenses: 'செலவுகள்', notifications: 'அறிவிப்புகள்', settings: 'அமைப்புகள்',
  today: 'இன்று', week: 'இந்த வாரம்', month: 'இந்த மாதம்', all: 'அனைத்தும்',
  sales: 'விற்பனை', received: 'பெற்றது', outstanding: 'கடன் நிலுவை', overdue: 'தவணை கடந்தது', expense: 'செலவு', net: 'நிகர',
  tapToSpeak: 'பேச அழுத்தவும்', listening: 'கேட்கிறேன்… நிறுத்த அழுத்தவும்', thinking: 'புரிந்துகொள்கிறேன்…',
  confirmSave: 'உறுதிசெய்து சேமி', cancel: 'ரத்து', total: 'மொத்தம்', walkin: 'நேரடி வாடிக்கையாளர்', credit: 'கடன்', cash: 'பணம்',
  balance: 'நிலுவை', paid: 'செலுத்தியது', status_PAID: 'செலுத்தப்பட்டது', status_PARTIALLY_PAID: 'பகுதி', status_UNPAID: 'நிலுவை',
  recordPayment: 'பணம் பதிவு', amount: 'தொகை', save: 'சேமி', sendReminder: 'நினைவூட்டு', addCustomer: 'வாடிக்கையாளர் சேர்', name: 'பெயர்',
  addExpense: 'செலவு சேர்', language: 'ஆப் மொழி',
};

const DICTS: Record<Lang, Partial<Dict>> = { en, hi, kn, ta };
export type TKey = keyof Dict;

export function translate(lang: Lang, key: TKey, vars?: Record<string, string | number>): string {
  let s = (DICTS[lang]?.[key] ?? en[key]) as string;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  return s;
}

export function useT() {
  const { shop } = useAuth();
  const lang = ((shop?.ui_language as Lang) || 'en') as Lang;
  return { t: (k: TKey, v?: Record<string, string | number>) => translate(lang, k, v), lang };
}
