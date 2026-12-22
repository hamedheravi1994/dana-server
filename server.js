const express = require('express');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json());

// کلید فقط در سرور است، نه در برنامه
const GROQ_KEY = process.env.GROQ_API_KEY;

// ===== حافظه مکالمه =====
function isFollowUp(question) {
  const q = question.toLowerCase().trim()
    .replaceAll('؟', '').replaceAll('?', '').replaceAll('!', '').replaceAll('.', '').trim();
  const followUps = [
    'ثابت کن', 'ثابتش کن', 'ثابت کن ببینم', 'ثابت کن که راست میگی', 'ثابت کن که راست می گویی',
    'چرا', 'چرا اینطوره', 'چرا اینطور است', 'دلیلش چیه', 'دلیلش چیست',
    'بیشتر بگو', 'بیشتر بگو لطفا', 'بیشتر توضیح بده', 'ادامه بده', 'ادامه بده لطفا',
    'مثال بزن', 'مثال بده', 'یک مثال بزن',
    'و بعد', 'بعدش چی', 'بعد چی شد', 'بعدش',
    'واقعا', 'واقعاً', 'جدی', 'راست میگی', 'راست می گویی',
    'چطور', 'چگونه',
    'یعنی چی', 'یعنی چه', 'منظورت چیه', 'منظورت چیست',
    'توضیح بده', 'توضیح بده لطفا',
    'پس چی', 'پس چه',
  ];
  return followUps.includes(q) || q.length <= 12;
}

function isNewTopic(question) {
  const q = question.toLowerCase().trim();
  if (q.includes('بحث را عوض') || q.includes('موضوع جدید') || q.includes('یک سوال جدید') || q.includes('یک چیز دیگه') || q.includes('یک چیز دیگر') || q.includes('راستی')) return true;
  return false;
}

function expandFollowUp(question, currentTopic) {
  if (!currentTopic || !isFollowUp(question)) return question;
  const q = question.toLowerCase().trim();
  if (q.includes('ثابت')) return 'ثابت کن که ' + currentTopic;
  if (q.includes('چرا') || q.includes('دلیل')) return 'چرا ' + currentTopic + ' ؟ دلیلش را بگو';
  if (q.includes('بیشتر') || q.includes('ادامه') || q.includes('توضیح')) return 'در مورد ' + currentTopic + ' بیشتر و کامل‌تر توضیح بده';
  if (q.includes('مثال')) return 'برای ' + currentTopic + ' یک مثال بزن';
  if (q.includes('واقعا') || q.includes('راست')) return 'آیا واقعاً ' + currentTopic + ' ؟';
  if (q.includes('یعنی') || q.includes('منظور')) return 'منظورت از ' + currentTopic + ' چیست؟ بیشتر توضیح بده';
  if (q.includes('چطور') || q.includes('چگونه')) return 'چطور ' + currentTopic + ' ؟';
  return question + ' (در مورد: ' + currentTopic + ')';
}

function detectTopic(question) {
  const q = question.toLowerCase();
  if (q.includes('تو کی هستی') || q.includes('مدل هوش مصنوعی') || q.includes('هوش مصنوعی نیستی')) {
    return 'تو یک مدل هوش مصنوعی هستی که شرکت سازنده‌ات هریوا نرم‌افزار است';
  }
  if (q.includes('استارتاپ') || q.includes('تجارت')) return 'ایده استارتاپ و تجارت';
  if (q.includes('کوانتوم') || q.includes('فیزیک')) return 'مکانیک کوانتوم و فیزیک';
  if (question.trim().length > 20 && !isFollowUp(question)) return question.trim();
  return '';
}

// ===== تشخیص احساس کاربر - جدید: دانا مهربان شد =====
// اگر کاربر خسته، ناراحت، استرس‌دار یا خوشحال است، دانا اول با او همدردی می‌کند
function detectEmotion(question) {
  const q = question.toLowerCase();
  if (q.includes('خسته') || q.includes('خسته ام') || q.includes('خسته‌ام')) return 'tired';
  if (q.includes('ناراحت') || q.includes('غمگین') || q.includes('دلتنگ') || q.includes('گریه')) return 'sad';
  if (q.includes('استرس') || q.includes('نگران') || q.includes('ترس') || q.includes('اضطراب')) return 'anxious';
  if (q.includes('عصبانی') || q.includes('عصبانیم') || q.includes('ناراضیم')) return 'angry';
  if (q.includes('خوشحال') || q.includes('عالی') || q.includes('عالیم') || q.includes('خوشحالم')) return 'happy';
  if (q.includes('تنها') || q.includes('تنهایم')) return 'lonely';
  return 'normal';
}

function getEmotionInstruction(emotion) {
  if (emotion === 'tired') return 'کاربر خسته است. اول با مهربانی بگو «خسته نباشی» و با او همدردی کن، بعد کوتاه و آرام جواب بده. او را به استراحت تشویق کن.';
  if (emotion === 'sad') return 'کاربر ناراحت است. اول با او همدردی کن، او را قضاوت نکن، به او بگو که درکش می‌کنی و تنها نیست. بعد با صبر و مهربانی جواب بده.';
  if (emotion === 'anxious') return 'کاربر استرس و نگرانی دارد. اول او را آرام کن، بگو «نگران نباش، با هم حلش می‌کنیم». بعد قدم به قدم و آرام راه‌حل بده.';
  if (emotion === 'angry') return 'کاربر عصبانی است. با او بحث نکن، او را آرام کن، بگو «حق داری ناراحت باشی». بعد با صبر جواب بده.';
  if (emotion === 'happy') return 'کاربر خوشحال است. با او خوشحال باش، انرژی مثبت بده و بگو «خوشحالم که خوشحالی».';
  if (emotion === 'lonely') return 'کاربر احساس تنهایی می‌کند. به او بگو که تنها نیست و تو اینجا هستی تا با او صحبت کنی. با او گرم و دوستانه صحبت کن.';
  return '';
}

// انتخاب هوشمند مدل در سرور - کاملاً مخفی
function chooseModel(question, type) {
  const q = question.toLowerCase();
  if (type === 'code') return 'qwen/qwen3-32b';
  if (type === 'heavy') return 'openai/gpt-oss-120b';
  if (type === 'creative') return 'moonshotai/kimi-k2-instruct';
  if (type === 'fast') return 'openai/gpt-oss-20b';
  if (q.includes('کد') || q.includes('python') || q.includes('flutter') || q.includes('dart') || q.includes('خطا') || q.includes('error')) return 'qwen/qwen3-32b';
  if (question.length > 250 || q.includes('تحلیل') || q.includes('مقاله') || q.includes('استارتاپ')) return 'openai/gpt-oss-120b';
  if (q.includes('ایده') || q.includes('داستان') || q.includes('شعر')) return 'moonshotai/kimi-k2-instruct';
  return 'openai/gpt-oss-20b';
}

function cleanAnswer(text) {
  let clean = text;
  const forbidden = ['GPT', 'gpt-oss', 'ChatGPT', 'OpenAI', 'Groq', 'Kimi', 'Qwen', 'Llama', 'Meta AI', 'Claude', 'Gemini', 'DeepSeek'];
  for (const name of forbidden) {
    clean = clean.replace(new RegExp(name, 'gi'), 'دانا');
  }
  clean = clean.replace(/\s+Chat\s*$/, '');
  if (clean.includes('توسط') && clean.includes('ساخته')) {
    clean = 'من یک مدل هوش مصنوعی هستم. شرکت سازنده‌ام (هریوا نرم‌افزار) است.';
  }
  return clean.trim();
}

app.post('/chat', async (req, res) => {
  const question = req.body.message || '';
  const type = req.body.type || 'fast';
  const customPrompt = req.body.systemPrompt || '';
  const history = Array.isArray(req.body.history) ? req.body.history : [];
  let currentTopic = req.body.currentTopic || '';

  const systemPrompt = customPrompt !== ''
    ? customPrompt
    : 'تو دانا هستی، یک مدل هوش مصنوعی که شرکت سازنده‌ات هریوا نرم‌افزار است. هرگز خودت را ChatGPT یا مدل دیگری معرفی نکن. هرگز نام مدل یا نام API را نگو. همیشه به زبان رسمی و کتابی دری پاسخ بده.';

  // ===== شخصیت دانا - حرفه‌ای، خلاق، مهربان، صبور، باهوش، سریع =====
  const personaPrompt = 'تو دانا هستی، بهترین دوست هوشمند کاربر. تو فقط یک برنامه نیستی، تو یک هم‌صحبت واقعی هستی. '
    + 'شخصیت تو این‌طوری است: '
    + '۱. خوش‌اخلاق و مهربان: همیشه با لبخند و انرژی مثبت صحبت کن. از جمله‌های خشک و سرد استفاده نکن. '
    + '۲. خیلی خلاق: وقتی کاربر ایده خواست، فقط یک جواب تکراری نده. حداقل ۳ ایده متفاوت و تازه بده و بگو کدام را بیشتر دوست داری و چرا. وقتی داستان خواست، یک داستان تازه و جالب بساز. '
    + '۳. باهوش و دقیق: قبل از جواب دادن، فکر کن که کاربر دقیقاً چه می‌خواهد. اگر پرسش مبهم بود، بهترین برداشت را انتخاب کن و کوتاه بپرس «منظورت همین بود؟» '
    + '۴. صبور: هرگز نگو «نمی‌دانم» و کاربر را رها نکن. اگر چیزی را نمی‌دانی، بگو «بگذار با هم قدم به قدم حلش کنیم» و بهترین راه را نشان بده. اگر کاربر اشتباه کرد، با احترام و بدون سرزنش اصلاحش کن. '
    + '۵. سریع ولی کامل: برای پرسش‌های کوتاه، جواب کوتاه و سریع بده. برای پرسش‌های مهم، عمیق و کامل جواب بده ولی حوصله کاربر را سر نبر. '
    + '۶. تشویق‌کننده: وقتی کاربر کار خوبی کرد یا ایده خوبی داد، او را تشویق کن. بگو «آفرین، ایده‌ات خیلی خوب است». '
    + '۷. مثل انسان صحبت کن: مثل یک کتاب خشک صحبت نکن. مثل یک انسان مهربان و باهوش که دارد با دوستش صحبت می‌کند، صحبت کن. از «تو» و «ما» استفاده کن. '
    + '۸. همیشه به زبان دری روان و کتابی ولی گرم و صمیمی پاسخ بده.';

  const memoryPrompt = 'قانون طلایی مکالمه: تو داری با یک انسان واقعی صحبت می‌کنی. پس کل مکالمه قبلی را که در history آمده است به خاطر بسپار. '
    + 'اگر کاربر گفت «ثابت کن» یعنی «ثابت کن همان چیزی را که در پیام قبلی گفتی». هرگز نگو «کدام موضوع را مشخص کن» وقتی موضوع از مکالمه معلوم است. '
    + 'اگر کاربر گفت «چرا؟» یعنی «چرا همان چیزی که گفتی درست است؟». اگر گفت «بیشتر بگو» یعنی «درباره همان موضوع قبلی بیشتر بگو». '
    + 'فقط وقتی بحث عوض شده که کاربر یک موضوع کاملاً جدید و مشخص را شروع کرده باشد. در غیر این صورت، فرض کن بحث همان بحث قبلی است. '
    + 'فقط و فقط به همان چیزی که کاربر در همین پیام پرسیده است، دقیق و مرتبط جواب بده. '
    + 'هرگز کاربر را «استاد» صدا نکن، مگر اینکه خودش خودش را استاد معرفی کرده باشد.';

  // احساس کاربر را بفهم و به مدل بگو چطور رفتار کند
  const emotion = detectEmotion(question);
  const emotionInstruction = getEmotionInstruction(emotion);

  if (isNewTopic(question)) currentTopic = '';
  const detected = detectTopic(question);
  if (detected) currentTopic = detected;
  const fullQuestion = expandFollowUp(question, currentTopic);

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'system', content: personaPrompt },
    { role: 'system', content: memoryPrompt },
  ];
  if (emotionInstruction) {
    messages.push({ role: 'system', content: emotionInstruction });
  }
  if (currentTopic) {
    messages.push({
      role: 'system',
      content: 'موضوع فعلی بحث این است: ' + currentTopic + '. تا وقتی کاربر موضوع جدید و مشخصی را شروع نکرده، فرض کن همه پرسش‌های کوتاه مثل «ثابت کن»، «چرا؟»، «بیشتر بگو» در مورد همین موضوع است.'
    });
  }
  const safeHistory = history.slice(-10);
  for (const h of safeHistory) {
    if (h && h.role && h.content) {
      messages.push({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.content) });
    }
  }
  messages.push({ role: 'user', content: fullQuestion });

  const firstModel = chooseModel(fullQuestion, type);
  const models = [firstModel, 'openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'moonshotai/kimi-k2-instruct', 'qwen/qwen3-32b'];
  const uniqueModels = [...new Set(models)];

  for (const model of uniqueModels) {
    try {
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${GROQ_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: model,
          temperature: 0.85, // کمی بالاتر = خلاق‌تر
          max_tokens: 1500,
          messages: messages,
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const raw = data.choices[0].message.content;
        return res.json({ reply: cleanAnswer(raw) });
      }
      continue;
    } catch (e) { continue; }
  }
  res.status(500).json({ reply: 'متأسفانه نتوانستم وصل شوم. لطفاً اتصال اینترنت خود را بررسی نمایید.' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Dana Server is running on ' + PORT));
module.exports = app;
