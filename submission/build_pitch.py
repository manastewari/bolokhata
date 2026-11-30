"""Build the text-based hackathon pitch PDF (requires reportlab)."""
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph
from reportlab.lib.styles import ParagraphStyle

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output' / 'pdf'
OUT.mkdir(parents=True, exist_ok=True)
FONT = Path('C:/Windows/Fonts/segoeui.ttf')
BOLD = Path('C:/Windows/Fonts/segoeuib.ttf')
if FONT.exists():
    pdfmetrics.registerFont(TTFont('Body', str(FONT)))
    pdfmetrics.registerFont(TTFont('Bold', str(BOLD)))
else:
    pdfmetrics.registerFont(TTFont('Body', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'))
    pdfmetrics.registerFont(TTFont('Bold', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'))
pdfmetrics.registerFontFamily('Body', normal='Body', bold='Bold')
W, H = 960, 540
BG, INK, TEAL, MUTED = '#F7F8F3', '#16332F', '#0F766E', '#526A64'
DEST = OUT / 'BoloKhata-Pitch.pdf'
c = canvas.Canvas(str(DEST), pagesize=(W,H))
c.setTitle('BoloKhata - Hackathon Prototype Pitch')
c.setAuthor('BoloKhata')

def text(s, x, y, width, size=20, color=INK, bold=False, leading=None):
    p = Paragraph(s, ParagraphStyle('p', fontName='Bold' if bold else 'Body', fontSize=size,
        leading=leading or size*1.35, textColor=HexColor(color), spaceAfter=0))
    _, h = p.wrap(width, H)
    assert y+h < H-35, (s, y+h)
    p.drawOn(c, x, H-y-h)
    return h

def start(n, label, title):
    c.setFillColor(HexColor(BG)); c.rect(0,0,W,H,fill=1,stroke=0)
    c.setFillColor(HexColor(TEAL)); c.rect(42,H-48,28,5,fill=1,stroke=0)
    text('BOLOKHATA  /  '+label.upper(),82,33,800,12,TEAL,bold=True)
    text(title,42,83,875,35,bold=True,leading=42)
    c.setStrokeColor(HexColor('#D4DFD8')); c.line(42,37,W-42,37)
    c.setFillColor(HexColor(MUTED)); c.setFont('Body',10)
    c.drawString(42,20,'Working prototype  |  November 2026')
    c.drawRightString(W-42,20,f'{n:02d} / 08')

def row(title, body, y, num=None):
    if num:
        text(num,42,y,60,25,TEAL,bold=True)
    x = 110 if num else 42
    text(title,x,y,780,22,bold=True)
    text(body,x,y+35,780,18,MUTED)

start(1,'Voice-first bookkeeping','Speak the sale. Keep the khata.')
text('BoloKhata',42,170,850,68,TEAL,bold=True)
text('Bills, customer credit and daily accounts<br/>for Indian neighbourhood shopkeepers.',46,268,820,27)
text('Hindi  /  English  /  Hinglish',46,368,800,22,TEAL,bold=True)
text('One Expo codebase for Android, iOS and a runnable web prototype.',46,421,840,17,MUTED)
c.showPage()

start(2,'Problem and solution','Bookkeeping competes with the customer queue')
text('The problem',42,160,390,24,TEAL,bold=True)
text('A shopkeeper serves customers, remembers prices and tracks udhaar at the same counter. Typing every item into a form adds work during a sale.',42,208,395,21)
text('Our approach',510,160,400,24,TEAL,bold=True)
text('Speak the purchase in familiar language. Review a bill checklist, correct it naturally, then confirm cash payment or add it to a customer account.',510,208,405,21)
text('The shopkeeper stays in control: missing or ambiguous prices become questions; saving requires confirmation.',42,402,860,23,TEAL,bold=True)
c.showPage()

start(3,'Working product','One instruction, two clear bill lines')
text('“Ek kilo rice pachaas rupaye aur ek Maggi packet chaalis rupaye.”',42,159,870,25,TEAL,bold=True)
for y,name,qty,amount in [(252,'Rice','1 kg','Rs 50'),(304,'Maggi','1 packet','Rs 40')]:
    text(name,52,y,310,24,bold=True); text(qty,420,y,240,24); text(amount,745,y,160,24,bold=True)
c.setStrokeColor(HexColor('#B9CEC4')); c.line(42,H-356,918,H-356)
text('Total',52,372,250,27,bold=True); text('Rs 90',745,372,170,27,TEAL,bold=True)
text('“Rice do kilo kar do” updates quantity. “Maggi hata do” removes it.<br/>The model extracts instructions; server code calculates totals in integer paise.',42,438,870,16,MUTED)
c.showPage()

start(4,'Users and opportunity','Begin with owner-operated kirana stores')
text('13 million',42,160,450,56,TEAL,bold=True)
text('Kirana stores in India',46,239,420,23,bold=True)
text('Market context from the FICCI-Deloitte October 2024 report, p. 109. This is the broad category, not a forecast of paying customers.',46,283,420,18,MUTED)
text('First users',530,162,380,24,TEAL,bold=True)
text('Hindi/Hinglish-speaking owners with an Android phone, frequent repeat customers and a paper or basic digital credit ledger.',530,210,380,21)
text('Initial target: 20 shops in one local market. Expand to 200 through referrals and distributor introductions only after retention is demonstrated.',530,334,380,18)
text('Pilot and expansion figures are proposed targets; no customer traction is claimed.',46,445,850,14,MUTED)
url='https://ficci.in/public/storage/SPDocument/24030/96dnNn2uqeYtundPb3PZoa8MZy8b8Y4g1Pjj8Knl.pdf'
c.linkURL(url,(42,43,460,65),relative=0)
c.setFont('Body',10); c.setFillColor(HexColor(TEAL)); c.drawString(46,50,'Source: FICCI-Deloitte, SPURring growth in FMCG, retail and e-commerce')
c.showPage()

start(5,'Dependencies and resilience','AI is an input layer; the ledger is our code')
row('OpenAI: speech and understanding','GPT-Transcribe turns recordings into text; gpt-6.2-sol extracts structured instructions. API charges and internet access are required for this experience.',158,'01')
row('If models fail or become costly','Current behavior: retain the draft and show a retry error. Key-free typed input has limited rules. Planned: usage caps, cost-per-bill tracking and provider evaluation.',264,'02')
row('Application, payments and messages','Expo + Node/Express + SQLite. Razorpay and Twilio integrations are optional; payments and notifications are simulated in the reviewer demo. Wispr/Claude adapters remain available.',370,'03')
c.showPage()

start(6,'Launch plan','Prove daily use in one market before expanding')
row('Weeks 1-2: onboard 20 shops','Founder-led counter demos and assisted setup. Compare a spoken bill with the shopkeeper’s normal process; collect consented examples of corrections.',157,'01')
row('Weeks 3-4: measure repeat use','Track weekly active shops, time to a correct bill, correction frequency and API cost per confirmed bill. Interview shops that stop using the app.',263,'02')
row('Then: referrals and distributor introductions','Target 200 shops after reliable repeat use. Test a capped subscription with pilot users; price is a hypothesis until willingness to pay and service costs are measured.',369,'03')
c.showPage()

start(7,'Evidence and limits','A tested prototype, ready for a shop-floor pilot')
text('Working now',42,163,400,24,TEAL,bold=True)
text('• Multilingual bill instructions and corrections<br/>• Clarification before ambiguous prices are accepted<br/>• Confirmed bills, customer credit and collections<br/>• Daily dashboard and persistent SQLite ledger<br/>• Key-free reviewer startup',42,211,425,20,leading=32)
text('Still to validate',522,163,390,24,TEAL,bold=True)
text('• Noise, accents and real shop recordings<br/>• Latency and API cost under repeated use<br/>• Native release packaging and device coverage<br/>• Production delivery, payments and security<br/>• Merchant retention and willingness to pay',522,211,395,20,leading=32)
text('26 automated checks passed; 10 live OpenAI text-instruction scenarios passed. These checks are not a measured speech-accuracy benchmark.',42,459,860,15,MUTED)
c.showPage()

start(8,'Try the prototype','One command opens the app')
text('docker compose up --build -d',42,175,870,32,TEAL,bold=True)
text('Open http://localhost:3000',42,240,870,28,bold=True)
text('The sample-shop dashboard opens without a .env file or secret keys.<br/>Use Bolo → Type instead to create a sample bill and explore the ledger.',42,307,850,22)
text('Optional: add your own OpenAI key to enable recorded voice and AI understanding. Payments and messaging stay simulated in reviewer mode.',42,395,850,19,MUTED)
c.showPage()
c.save()
print(DEST)
