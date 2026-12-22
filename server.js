const express = require('express');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json());

// کلید فقط در سرور است، نه در برنامه
const GROQ_KEY = process.env.GROQ_API_KEY;

// انتخاب هوشمند مدل در سرور - کاملاً مخفی
function chooseModel(question) {
  const q = question.toLowerCase();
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
  const forbidden = ['GPT', 'gpt-oss', 'ChatGPT', 'OpenAI', 'Groq', 'Kimi', 'Qwen', 'Llama', 'Meta AI', 'Claude', 'Gemini'];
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
  const firstModel = chooseModel(question);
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
          max_tokens: 1000,
          messages: [
            { role: 'system', content: 'تو دانا هستی، یک مدل هوش مصنوعی که شرکت سازنده‌ات هریوا نرم‌افزار است. هرگز خودت را ChatGPT یا مدل دیگری معرفی نکن. هرگز نام مدل یا نام API را نگو. همیشه به زبان رسمی و کتابی دری پاسخ بده.' },
            { role: 'user', content: question },
          ],
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const raw = data.choices[0].message.content;
        return res.json({ reply: cleanAnswer(raw) });
      }
    } catch (e) { continue; }
  }
  res.status(500).json({ reply: 'متأسفانه نتوانستم وصل شوم. لطفاً اتصال اینترنت خود را بررسی نمایید.' });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Dana Server is running on ' + PORT));
module.exports = app;
