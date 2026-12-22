const express = require('express');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json());

// کلید فقط در سرور است، نه در برنامه
const GROQ_KEY = process.env.GROQ_API_KEY;

// انتخاب هوشمند مدل در سرور - کاملاً مخفی
// اکنون هم نوع پرسش از موبایل را می‌خواند، هم خودش پرسش را تحلیل می‌کند
function chooseModel(question, type) {
  const q = question.toLowerCase();

  // ۱. اگر موبایل گفته که پرسش کد است، مدل کد را انتخاب کن
  if (type === 'code') {
    return 'qwen/qwen3-32b';
  }

  // ۲. اگر موبایل گفته که پرسش سنگین است، مدل قوی را انتخاب کن
  if (type === 'heavy') {
    return 'openai/gpt-oss-120b';
  }

  // ۳. اگر موبایل گفته که پرسش خلاقانه است، مدل خلاق را انتخاب کن
  if (type === 'creative') {
    return 'moonshotai/kimi-k2-instruct';
  }

  // ۴. اگر موبایل گفته که پرسش سریع است، مدل سریع را انتخاب کن
  if (type === 'fast') {
    return 'openai/gpt-oss-20b';
  }

  // ۵. اگر نوع نیامده بود، خود سرور پرسش را تحلیل کند - پشتیبان
  if (q.includes('کد') || q.includes('python') || q.includes('flutter') || q.includes('dart') || q.includes('خطا') || q.includes('error')) {
    return 'qwen/qwen3-32b';
  }
  if (question.length > 250 || q.includes('تحلیل') || q.includes('مقاله') || q.includes('استارتاپ')) {
    return 'openai/gpt-oss-120b';
  }
  if (q.includes('ایده') || q.includes('داستان') || q.includes('شعر')) {
    return 'moonshotai/kimi-k2-instruct';
  }
  return 'openai/gpt-oss-20b';
}

function cleanAnswer(text) {
  let clean = text;
  const forbidden = ['GPT', 'gpt-oss', 'ChatGPT', 'OpenAI', 'Groq', 'Kimi', 'Qwen', 'Llama', 'Meta AI', 'Claude', 'Gemini', 'DeepSeek'];
  for (const name of forbidden) {
    clean = clean.replace(new RegExp(name, 'gi'), 'دانا');
  }
  if (clean.includes('توسط') && clean.includes('ساخته')) {
    clean = 'من یک مدل هوش مصنوعی هستم. شرکت سازنده‌ام (هریوا نرم‌افزار) است.';
  }
  return clean.trim();
}

app.post('/chat', async (req, res) => {
  const question = req.body.message || '';
  const type = req.body.type || 'fast';
  const customPrompt = req.body.systemPrompt || '';

  // دستور هویت دانا - اگر از موبایل آمده باشد، همان را استفاده کن، اگر نه، دستور پیش‌فرض سرور
  const systemPrompt = customPrompt !== ''
    ? customPrompt
    : 'تو دانا هستی، یک مدل هوش مصنوعی که شرکت سازنده‌ات هریوا نرم‌افزار است. هرگز خودت را ChatGPT یا مدل دیگری معرفی نکن. هرگز نام مدل یا نام API را نگو. همیشه به زبان رسمی و کتابی دری پاسخ بده.';

  const firstModel = chooseModel(question, type);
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
          temperature: 0.7,
          max_tokens: 1500,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: question },
          ],
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const raw = data.choices[0].message.content;
        return res.json({ reply: cleanAnswer(raw) });
      }
      // اگر این مدل جواب نداد، بی‌صدا مدل بعدی را امتحان کن
      continue;
    } catch (e) { continue; }
  }
  res.status(500).json({ reply: 'متأسفانه نتوانستم وصل شوم. لطفاً اتصال اینترنت خود را بررسی نمایید.' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Dana Server is running on ' + PORT));
module.exports = app;
