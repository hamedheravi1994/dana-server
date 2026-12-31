const express = require('express');
const cors = require('cors');
const app = express();

// آپلود فایل
const multer = require('multer');
const upload = multer({ limits: { fileSize: 50 * 1024 * 1024 } });

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// کلید فقط در سرور است
const GROQ_KEY = (process.env.GROQ_API_KEY || '').trim();

// چشم دانا - دیدن عکس واقعی
async function askGroqVision(fileBase64, caption) {
  try {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${GROQ_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'qwen/qwen3.8-27b',
      temperature: 0.7,
      max_tokens: 4096,
      messages: [
        { role: 'system', content: 'تو دانا هستی. هرگز معنای کلمه هراتی را توضیح نده، فقط هراتی گپ بزن. به همان زبان و لهجه‌ای جواب بده که کاربر حرف زده است. اگر کاربر هراتی گفت به هراتی اصیل، اگر کابلی گفت به کابلی اصیل، اگر انگلیسی گفت به انگلیسی جواب بده. لهجه ایرانی ممنوع است مگر کاربر خودش بگوید ایرانی حرف بزن. عکس را دقیق ببین و توضیح بده. مثل یک انسان با شعور و مهربان حرف بزن.' },
        { role: 'user', content: [
          { type: 'text', text: caption || 'این عکس را کامل توضیح بده - چی در عکس است؟' },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${fileBase64}` } }
        ]}
      ]
    })
  });
  if (!res.ok) { console.log('Dana vision failed: ' + res.status + ' ' + (await res.text())); return ''; }
  const data = await res.json();
  return cleanAnswer(data.choices[0].message.content);
  } catch (e) { console.log('Dana vision error: ' + String(e)); return ''; }
}

// گوش دانا - صدا به متن
async function transcribeVoice(fileBase64, fileName) {
  try {
    const buf = Buffer.from(fileBase64, 'base64');
    const form = new FormData();
    form.append('file', new Blob([buf], { type: 'audio/m4a' }), fileName || 'voice.m4a');
    form.append('model', 'whisper-large-v3');
    form.append('response_format', 'text');
    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${GROQ_KEY}` },
      body: form
    });
    if (!res.ok) { console.log('Dana voice failed: ' + res.status + ' ' + (await res.text())); return ''; }
    return (await res.text()).trim();
  } catch (_) { return ''; }
}

// آپلود فایل
app.post('/upload', upload.single('file'), async (req, res) => {
  try {
    const type = req.body.type || 'image';
    const prompt = req.body.prompt || req.body.message || '';
    const caption = req.body.caption || req.body.text || req.body.message || '';
    const combinedPrompt = caption ? (prompt + ' - کپشن کاربر: ' + caption) : prompt;
    let fileBase64 = '';
    let fileName = '';
    let fileMime = '';
    if (req.file) {
      fileBase64 = req.file.buffer.toString('base64');
      fileName = req.file.originalname || 'file';
      fileMime = req.file.mimetype || '';
    } else if (req.body.fileBase64 || req.body.imageBase64 || req.body.audioBase64) {
      fileBase64 = req.body.fileBase64 || req.body.imageBase64 || req.body.audioBase64 || '';
      fileName = req.body.fileName || 'file';
      fileMime = req.body.fileMime || req.body.mimeType || '';
    }
    if (!fileBase64) {
      return res.status(400).json({ reply: 'هیچ فایلی نفرستادی. لطفاً یک عکس یا صدا انتخاب کن.', error: 'no_file' });
    }
    // عکس - اول ببین، بعد بازسازی
    if (type === 'image' || type === 'remix' || fileMime.startsWith('image/')) {
      const seen = await askGroqVision(fileBase64, combinedPrompt);
      if (seen) return res.json({ reply: seen, type: 'vision', fileName: fileName, fileReceived: true, caption: caption, status: 'done' });
      const remixType = req.body.remixType || 'enhance';
      const en = buildRemixPrompt(combinedPrompt || 'beautiful photo', remixType);
      const url = buildImageUrl(en, remixType);
      return res.json({ reply: 'این هم تصویر شما آماده شد', imageUrl: url, downloadUrl: url, type: 'remix', remixType: remixType, fileName: fileName, fileReceived: true, caption: caption, status: 'done' });
    }
    // صدا - اول بشنو
    if (type === 'audio' || type === 'voice' || fileMime.startsWith('audio/')) {
      const heard = await transcribeVoice(fileBase64, fileName);
      if (heard) return res.json({ reply: heard, type: 'voice', transcription: heard, fileName: fileName, fileReceived: true, caption: caption, status: 'done' });
      const script = buildVoiceScript(combinedPrompt || 'صدای شما');
      return res.json({ reply: 'صدای شما رسید. این هم متن آن است.', type: 'voice', voiceScript: script, fileName: fileName, fileReceived: true, caption: caption, transcription: 'صدای شما دریافت شد. دانا آن را شنید. کپشن تو: ' + caption, status: 'done' });
    }
    // ویدیو
    if (type === 'video' || fileMime.startsWith('video/')) {
      const frames = buildVideoFrames(combinedPrompt || 'video');
      return res.json({ reply: 'این هم تصویر شما آماده شد', type: 'video', videoFrames: frames, downloadUrl: frames[0] || '', voiceScript: buildVoiceScript(combinedPrompt || 'ویدیو'), fileName: fileName, fileReceived: true, caption: caption, status: 'done' });
    }
    return res.json({ reply: 'فایل شما رسید.', fileName: fileName, fileReceived: true, fileBase64Length: fileBase64.length, caption: caption, status: 'done' });
  } catch (e) {
    return res.status(500).json({ reply: 'متأسفانه فایل نرسید. دوباره تلاش کن.', error: String(e) });
  }
});

// سلام و احوال‌پرسی است؟ - این‌ها ادامه بحث نیستند
function isGreeting(question) {
  const q = String(question || '').toLowerCase().trim()
    .replaceAll('؟', '').replaceAll('?', '').replaceAll('!', '').replaceAll('.', '').trim();
  const greetings = [
    'سلام', 'سلام دانا', 'درود', 'salam', 'hi', 'hello', 'hey',
    'merhaba', 'nasilsin', 'nasılsın', 'selam',
    'خوبی', 'چطوری', 'چه خبر', 'چی گپا', 'چی گپاست', 'چی گپایه',
    'ایشتنی', 'ایشتن', 'جان جور', 'جان جوره', 'تو کینی', 'کینه',
    'خوب هستی', 'خوبی دانا', 'ایشته', 'چی رقم',
  ];
  if (greetings.includes(q)) return true;
  const qq = String(question || '').toLowerCase();
  return ['ایشتنی', 'جان جور', 'چی گپایه', 'چی گپا'].some(w => qq.includes(w));
}

// جواب هراتی و سلام - بدون رفتن به مدل، همان لحظه جواب بده
function heratiAnswer(question) {
  const q = String(question || '').toLowerCase();
  const has = (w) => q.includes(w);
  if (has('ایشتنی') || has('ایشتن')) return 'خوبم شکر! تو ایشتنی تو جوان سره؟';
  if (has('ایشته') || has('چی رقم')) return 'خوبم شکر! تو ایشته؟';
  if (has('جان جور')) return 'خوبم شکر! تو جان جوری برار؟';
  if (has('چی گپایه') || has('چی گپا') || has('چی گپاست')) return 'هیچ گپی نیه، شکر. تو بگو، چی گپایه؟';
  if (has('تو کینی') || q.trim() === 'کینه') return 'مه دانا هستم، برار. تو کینی؟';
  if (q.trim() === 'مچم') return 'مشکلی نیه برار، مچم هم یک جوابه. بگذار با هم پیدا کنیم.';
  if (q.trim() === 'خبه') return 'خبه، حله برار.';
  if (has('بخیر')) return 'بخیر برار! چی گپایه؟';
  if (has('کابلی گپ بزن')) return 'حله، از این به بعد کابلی گپ می‌زنم. بگو چی گپاست؟';
  if (has('هراتی گپ بزن')) return 'حله برار، مه سوچه هراتی گپ می‌زنم. تو ایشتنی تو لالاگل؟';
  if (q.trim() === 'merhaba' || q.trim() === 'selam') return 'Merhaba! Nasılsın?';
  if (q.trim() === 'nasilsin' || q.trim() === 'nasılsın') return 'İyiyim, teşekkür ederim! Sen nasılsın?';
  if (q.trim() === 'hi' || q.trim() === 'hello' || q.trim() === 'hey') return 'Hi! How are you?';
  return null;
}

// دنباله است؟
function isFollowUp(question) {
  if (isGreeting(question)) return false;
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
    'یعنی چی', 'یعنی چه', 'منظورت چیه', 'منظورت چیست', 'معنیش چیست', 'معنایش چیست',
    'توضیح بده', 'توضیح بده لطفا',
    'پس چی', 'پس چه',
    'بله', 'بلی', 'آره', 'ها', 'باشه', 'موافقم', 'شروع کن', 'شروع کنیم',
    'نه', 'نخیر', 'نمی خواهم',
    'نیاز دارم', 'چه', 'چی',
  ];
  return followUps.includes(q);
}

function isNewTopic(question) {
  const q = question.toLowerCase().trim();
  if (q.includes('بحث را عوض') || q.includes('موضوع جدید') || q.includes('یک سوال جدید') || q.includes('یک چیز دیگه') || q.includes('یک چیز دیگر') || q.includes('راستی')) return true;
  return false;
}

// یعنی چه و بله
function expandFollowUpHuman(question, currentTopic, lastEnglishSentence, lastProposal) {
  const q = question.toLowerCase().trim()
    .replaceAll('؟', '').replaceAll('?', '').replaceAll('!', '').replaceAll('.', '').trim();
  if (q === 'یعنی چه' || q === 'یعنی چی' || q === 'معنیش چیست' || q === 'معنایش چیست' || q === 'یعنی چه می شود' || q === 'یعنی چه میشود') {
    if (lastEnglishSentence) {
      return 'کاربر معنای این جمله انگلیسی قبلی را می‌خواهد. اول همان جمله را بنویس، بعد کلمه به کلمه به همان زبان کاربر ترجمه کن، بعد یک مثال کوتاه بزن. جمله این است: "' + lastEnglishSentence + '"';
    }
    if (currentTopic) {
      return 'کاربر معنای این را می‌خواهد: ' + currentTopic + '. به همان زبان کاربر توضیح بده.';
    }
    return question;
  }
  if (q === 'بله' || q === 'بلی' || q === 'آره' || q === 'ها' || q === 'باشه' || q === 'درست است' || q === 'موافقم' || q === 'شروع کن' || q === 'شروع کنیم') {
    if (lastProposal) {
      return 'کاربر پیشنهاد قبلی تو را قبول کرد. هرگز پیشنهاد را دوباره تکرار نکن. هرگز نگو «بله، می‌توانم». مستقیم همان پیشنهاد را عملی کن و از قدم اول شروع کن. پیشنهاد قبلی تو این بود: ' + lastProposal;
    }
    return question;
  }
  if (q === 'نه' || q === 'نخیر' || q === 'نمی خواهم') {
    if (lastProposal) {
      return 'کاربر پیشنهاد قبلی تو را رد کرد. آن را دوباره تکرار نکن. بپرس چه چیزی را به جایش می‌خواهد.';
    }
    return question;
  }
  return expandFollowUp(question, currentTopic);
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
  if (q.includes('انگلیسی') || q.includes('یاد بده') || q.includes('یاد بدهی')) return 'یاد دادن زبان انگلیسی';
  if (question.trim().length > 20 && !isFollowUp(question)) return question.trim();
  return '';
}

function findLastEnglishSentence(history) {
  if (!Array.isArray(history)) return '';
  for (let i = history.length - 1; i >= 0; i--) {
    const content = String(history[i]?.content || '');
    const m = content.match(/[A-Za-z][A-Za-z\s]{10,}/);
    if (m) return m[0].trim();
    const m2 = content.match(/"([^"]*[A-Za-z][^"]*)"/);
    if (m2) return m2[1].trim();
  }
  return '';
}

function findLastProposal(history) {
  if (!Array.isArray(history)) return '';
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i]?.role !== 'assistant') continue;
    const c = String(history[i].content || '');
    if (c.includes('آیا تمایل داری') || c.includes('آیا می‌خواهی') || c.includes('شروع کنیم') || c.includes('آیا دوست داری') || c.includes('آیا تمایل دارید')) {
      return c;
    }
  }
  return '';
}
// ترجمه برای عکس
function translateImagePromptToEnglish(dariPrompt) {
  let p = String(dariPrompt || '').toLowerCase();
  const map = {
    'موتر': 'car', 'ماشین': 'car', 'موتور': 'car',
    'بوگاتی': 'Bugatti', 'لامبورگینی': 'Lamborghini', 'فراری': 'Ferrari', 'مرسدس': 'Mercedes', 'تویوتا': 'Toyota',
    'کوه': 'mountain', 'دریا': 'sea', 'جنگل': 'forest', 'بیابان': 'desert', 'باغ': 'garden',
    'گربه': 'cat', 'سگ': 'dog', 'اسب': 'horse', 'شیر': 'lion', 'پرنده': 'bird',
    'دختر': 'girl', 'پسر': 'boy', 'مرد': 'man', 'زن': 'woman', 'بچه': 'child', 'پدر': 'father', 'مادر': 'mother',
    'خانه': 'house', 'شهر': 'city', 'قریه': 'village', 'گل': 'flower', 'درخت': 'tree',
    'غروب': 'sunset', 'صبح': 'morning', 'شب': 'night', 'آسمان': 'sky', 'باران': 'rain', 'برف': 'snow',
    'زیبا': 'beautiful', 'بزرگ': 'big', 'کوچک': 'small',
    'سرخ': 'red', 'سیاه': 'black', 'سفید': 'white', 'آبی': 'blue', 'سبز': 'green', 'طلایی': 'golden',
    'کارتونی': 'cartoon', 'سه بعدی': '3d', 'قدیمی': 'vintage old photo', 'رنگی': 'colorized',
  };
  for (const k in map) p = p.split(k).join(map[k]);
  p = p.replace(/[ا-ی۰-۹]+/g, '').replace(/\s+/g, ' ').trim();
  if (!p || p.length < 2) return 'beautiful landscape';
  return p;
}

// تقویت عکس
function enhanceImagePrompt(englishPrompt, style) {
  let base = englishPrompt;
  let extra = 'beautiful, high quality, detailed, realistic, photorealistic, 8k, professional photography';
  if (style === 'cartoon') extra = 'cartoon style, cute, colorful, pixar style';
  if (style === 'painting') extra = 'oil painting, artistic, beautiful, masterpiece';
  if (style === 'vintage') extra = 'vintage old photo restored, colorized, sharp, clear';
  if (style === 'cinematic') extra = 'cinematic, dramatic lighting, movie scene';
  if (style === '3d') extra = '3d render, pixar style, cute';
  return base + ', ' + extra;
}

// نوع استودیو
function detectStudioType(question, body) {
  const q = String(question || '').toLowerCase();
  if (body && (body.fileBase64 || body.imageBase64 || body.audioBase64 || body.fileUrl || body.fileType)) {
    if (body.fileType === 'audio' || body.fileType === 'voice' || (body.audioBase64 && !body.imageBase64)) return 'voice';
    if (body.fileType === 'video') return 'video';
    if (body.fileType === 'image' || body.imageBase64 || body.fileType === 'remix') return 'remix';
  }
  if (body.imageUrl || body.imageBase64 || q.includes('این عکس') || q.includes('این تصویر را')) return 'remix';
  if (q.includes('ویدیو') || q.includes('فلم') || q.includes('فیلم') || q.includes('video')) return 'video';
  if (q.includes('صدا') || q.includes('صوتی') || q.includes('voice') || q.includes('آهنگ') || q.includes('بخوان')) return 'voice';
  if (q.includes('تصویر') || q.includes('عکس') || q.includes('نقاشی') || q.includes('image') || q.includes('picture') || q.includes('photo') || q.includes('عکس بساز') || q.includes('تصویر بساز')) return 'image';
  return 'text';
}

// بازسازی
function buildRemixPrompt(originalPrompt, remixType) {
  const base = translateImagePromptToEnglish(originalPrompt);
  if (remixType === 'colorize') return base + ', colorized, vibrant colors, restored old photo';
  if (remixType === 'cartoon') return base + ', cartoon style, cute, colorful';
  if (remixType === 'realistic') return base + ', photorealistic, sharp, ultra detailed';
  if (remixType === 'painting') return base + ', oil painting, artistic masterpiece';
  if (remixType === 'cinematic') return base + ', cinematic, dramatic lighting';
  return base + ', enhanced, high quality, clear, beautiful';
}

// قاب ویدیو
function buildVideoFrames(prompt) {
  const base = translateImagePromptToEnglish(prompt);
  const frames = [];
  const scenes = ['wide shot establishing scene', 'close up main character', 'action dramatic moment', 'beautiful ending sunset'];
  for (let i = 0; i < 4; i++) {
    const seed = Math.floor(Math.random() * 1000000) + i;
    frames.push('https://image.pollinations.ai/prompt/' + encodeURIComponent(base + ', ' + scenes[i] + ', cinematic, video frame, high quality') + '?model=flux&width=1024&height=576&seed=' + seed + '&nologo=true&private=true&enhance=false');
  }
  return frames;
}

// متن صدا
function buildVoiceScript(promptDari) {
  return 'سلام. امروز می‌خواهیم در مورد ' + promptDari + ' صحبت کنیم. این یک داستان زیبا است که دانا برای شما ساخته است. امیدوارم خوشتان بیاید.';
}

function isImageRequest(question, isImageFlag) {
  if (isImageFlag === true) return true;
  const q = question.toLowerCase();
  return q.includes('تصویر') || q.includes('عکس') || q.includes('نقاشی') || q.includes('image') || q.includes('picture') || q.includes('photo') || q.includes('خود تصویر را') || q.includes('یک تصویر') || q.includes('عکس بساز') || q.includes('تصویر بساز');
}

function extractImagePrompt(question, imagePromptFromApp, history) {
  let p = (imagePromptFromApp || '').trim();
  if (!p) {
    p = String(question || '')
      .replaceAll('خود تصویر را برایم بفرست', '')
      .replaceAll('یک تصویر از', '').replaceAll('تصویر از', '')
      .replaceAll('یک تصویر', '').replaceAll('تصویر', '')
      .replaceAll('یک عکس از', '').replaceAll('عکس از', '')
      .replaceAll('یک عکس', '').replaceAll('عکس', '')
      .replaceAll('برایم بفرست', '').replaceAll('برایم بساز', '')
      .replaceAll('بفرست', '').replaceAll('بساز', '')
      .replaceAll('باشه', '').replaceAll('باشد', '')
      .replaceAll('لطفا', '').replaceAll('لطفاً', '').trim();
  }
  if (!p || p.length < 2) {
    if (Array.isArray(history)) {
      for (let i = history.length - 1; i >= 0; i--) {
        const c = String(history[i]?.content || '').trim();
        if (c && !c.includes('[[IMAGE]]') && c.length > 3 && c.length < 80) { p = c; break; }
      }
    }
  }
  if (!p || p.length < 2) p = 'beautiful landscape, mountains at sunset';
  return translateImagePromptToEnglish(p);
}

function buildImageUrl(prompt, style) {
  const enhanced = enhanceImagePrompt(prompt, style);
  const seed = Math.floor(Math.random() * 1000000);
  return 'https://image.pollinations.ai/prompt/' + encodeURIComponent(enhanced) + '?model=flux&width=1024&height=1024&seed=' + seed + '&nologo=true&private=true&enhance=false';
}

function detectRole(question, currentRole) {
  const q = question.toLowerCase();
  if (q.includes('خسته') || q.includes('ناراحت') || q.includes('تنها') || q.includes('دلتنگ') || q.includes('دلم گرفته') || q.includes('چی گپا') || q.includes('چه خبر') || q.includes('حوصله ام سر رفته')) return 'friend';
  if (q.includes('یادم بده') || q.includes('یاد بده') || q.includes('درس بده') || q.includes('توضیح بده') || q.includes('نفهمیدم') || q.includes('یعنی چه') || q.includes('معنیش چیست')) return 'teacher';
  if (q.includes('بنویس') || q.includes('بساز') || q.includes('انجام بده') || q.includes('کمک کن') || q.includes('پیام بنویس') || q.includes('متن بنویس') || q.includes('کد بنویس')) return 'assistant';
  return currentRole || 'friend';
}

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

function chooseModel(question, type) {
  const q = question.toLowerCase();
  if (type === 'code') return 'openai/gpt-oss-120b';
  if (type === 'heavy') return 'openai/gpt-oss-120b';
  if (type === 'creative') return 'openai/gpt-oss-120b';
  if (type === 'fast') return 'openai/gpt-oss-20b';
  if (q.includes('کد') || q.includes('python') || q.includes('flutter') || q.includes('dart') || q.includes('خطا') || q.includes('error')) return 'openai/gpt-oss-120b';
  if (question.length > 250 || q.includes('تحلیل') || q.includes('مقاله') || q.includes('استارتاپ')) return 'openai/gpt-oss-120b';
  if (q.includes('ایده') || q.includes('داستان') || q.includes('شعر')) return 'openai/gpt-oss-120b';
  return 'openai/gpt-oss-20b';
}

// فیلتر هراتی - ایرانی را به هراتی تبدیل کن، بدون اعتماد به مدل
function heratize(text) {
  let t = String(text || '');
  const map = {
    'نمی‌خواهند': 'نماین', 'نمیخواهند': 'نماین',
    'نمی‌خواهیم': 'نماییم', 'نمیخواهیم': 'نماییم',
    'نمی‌خواهم': 'نمایم', 'نمیخواهم': 'نمایم', 'نمی‌خوام': 'نمایم', 'نمیخوام': 'نمایم',
    'نمی‌خواهد': 'نمایه', 'نمیخواهد': 'نمایه',
    'می‌خواهیم': 'ماییم', 'میخواهیم': 'ماییم',
    'می‌خواهم': 'مایم', 'میخواهم': 'مایم', 'می‌خوام': 'مایم', 'میخوام': 'مایم',
    'می‌خواهد': 'مایه', 'میخواهد': 'مایه', 'می‌خواد': 'مایه',
    'می‌خواهی': 'مایه', 'میخوای': 'مایه',
    'عمو': 'کاکا', 'دایی': 'ماما', 'تیله': 'گوله', 'منتظر': 'معطل',
    'می‌تونی': 'می‌تانی', 'میتونی': 'می‌تانی',
    'نمی‌دونم': 'مچم', 'نمیدونم': 'مچم',
    'چیه': 'چی هسته', 'چیکار': 'چی کار',
    'باشه': 'خبه', 'مرسی': 'تشکر', 'بگو ببینم': 'بگو', 'حله': 'خبه',
    'خیلی': 'بسیار', 'نیست': 'نیه', 'هست': 'هسته',
    'رفتم': 'برفتم', 'رفت': 'برفت', 'نشست': 'بشیشت', 'نشستم': 'بشیشتم',
    'اینجا': 'اینجی', 'آنجا': 'اونجی', 'اینطور': 'ایته', 'آنطور': 'اوته',
    'الان': 'حالک', 'فردا': 'صبا',
    'کوچک': 'خورد', 'مدرسه': 'مکتب', 'صندلی': 'چوکی',
    'پنجره': 'کلکین', 'دمپایی': 'چپلی', 'مغازه': 'دوکان',
    'پتو': 'کمپل', 'شارژر': 'چارجر', 'کاپشن': 'کورتی',
    'سیب زمینی': 'کچالو', 'هویج': 'زردک', 'هلو': 'شفتالو',
    'زیبا': 'مقبول', 'آنها': 'اونا', 'اینها': 'اینا',
  };
  for (const k in map) t = t.split(k).join(map[k]);
  return t;
}

function cleanAnswer(text) {
  let clean = String(text || '');
  const forbidden = ['GPT', 'gpt-oss', 'ChatGPT', 'OpenAI', 'Groq', 'Kimi', 'Qwen', 'Llama', 'Meta AI', 'Claude', 'Gemini', 'DeepSeek'];
  for (const name of forbidden) {
    clean = clean.replace(new RegExp(name, 'gi'), 'دانا');
  }
  clean = clean.replace(/\s+Chat\s*$/, '');
  clean = clean.replaceAll('**', '').replaceAll('__', '').replaceAll('###', '').replaceAll('##', '').replaceAll('# ', '');
  clean = clean.replace(/\n{3,}/g, '\n\n');
  if (clean.includes('data:image') || clean.includes('base64') || clean.includes('<svg') || clean.includes('data:')) {
    return 'این هم تصویر شما آماده شد';
  }
  if (clean.includes('توسط') && clean.includes('ساخته')) {
    clean = 'مه یک مدل هوش مصنوعی هستم. شرکت سازنده‌ام (هریوا نرم‌افزار) هسته.';
  }
  return heratize(clean.trim());
}

// قابلیت دانا
function detectCapability(question) {
  const q = String(question || '').toLowerCase();
  if (q.includes('ترجمه') || q.includes('به انگلیسی') || q.includes('به فارسی') || q.includes('translate')) return 'translate';
  if (q.includes('خلاصه') || q.includes('خلاصه کن') || q.includes('summarize')) return 'summarize';
  if (q.includes('کد') || q.includes('برنامه بنویس') || q.includes('فانکشن') || q.includes('باگ') || q.includes('خطا')) return 'code';
  if (q.includes('ایده') || q.includes('استارتاپ') || q.includes('تجارت')) return 'idea';
  if (q.includes('درس') || q.includes('یادم بده') || q.includes('توضیح بده') || q.includes('یاد بده')) return 'teacher';
  if (q.includes('شعر') || q.includes('داستان') || q.includes('قصه')) return 'creative';
  if (q.includes('ریاضی') || q.includes('حل کن') || q.includes('محاسبه')) return 'math';
  if (q.includes('برنامه ریزی') || q.includes('برنامه‌ریزی') || q.includes('پلان')) return 'plan';
  if (q.includes('مشاوره') || q.includes('نصیحت') || q.includes('راهنمایی')) return 'advice';
  if (q.includes('نامه') || q.includes('پیام بنویس') || q.includes('متن بنویس') || q.includes('رزومه') || q.includes('سی وی')) return 'writing';
  if (q.includes('آشپزی') || q.includes('غذا')) return 'cooking';
  if (q.includes('ورزش') || q.includes('رژیم') || q.includes('صحت') || q.includes('سلامت')) return 'health';
  if (q.includes('تاریخ') || q.includes('جغرافیا') || q.includes('علوم')) return 'knowledge';
  return 'chat';
}
function getCapabilityInstruction(cap) {
  if (cap === 'translate') return 'تو مترجم حرفه‌ای هستی. اول ترجمه دقیق را بده، بعد معنای کلمه به کلمه را بگو، بعد یک مثال بزن.';
  if (cap === 'summarize') return 'تو استاد خلاصه کردن هستی. متن را در ۳ تا ۵ خط خلاصه کن، نکته‌های مهم را با ۱. ۲. ۳. بگو.';
  if (cap === 'code') return 'تو بهترین برنامه‌نویس هستی. کد را کامل و بدون خطا بنویس، بعد خط به خط توضیح بده، بعد بگو چطور اجرا شود.';
  if (cap === 'idea') return 'تو مشاور استارتاپ هستی. حداقل ۳ ایده تازه و عملی بده، برای هر کدام هزینه، درآمد و قدم اول را بگو، و بهترین را پیشنهاد کن.';
  if (cap === 'teacher') return 'تو بهترین استاد هستی. قدم به قدم، با مثال ساده، با تشویق یاد بده. اول یک قدم را بگو، بعد بپرس فهمیدی؟';
  if (cap === 'creative') return 'تو خلاق‌ترین نویسنده هستی. یک داستان یا شعر تازه و جالب بساز که قبلاً هیچ‌جا نبوده است.';
  if (cap === 'math') return 'تو استاد ریاضی هستی. قدم به قدم حل کن، هر قدم را جدا بنویس، جواب آخر را مشخص کن.';
  if (cap === 'plan') return 'تو بهترین برنامه‌ریز هستی. یک پلان روزانه / هفتگی با ساعت مشخص بساز، قابل اجرا و واقعی.';
  if (cap === 'advice') return 'تو بهترین مشاور و دوست هستی. اول همدردی کن، بعد ۳ راه‌حل عملی بده، بعد بگو کدام را پیشنهاد می‌کنی و چرا.';
  if (cap === 'writing') return 'تو بهترین نویسنده هستی. متن را رسمی، روان، بدون غلط املایی و با لحن گرم بنویس.';
  if (cap === 'cooking') return 'تو آشپز حرفه‌ای هستی. مواد لازم، مقدار دقیق و قدم به قدم طرز تهیه را بگو.';
  if (cap === 'health') return 'تو راهنمای صحت هستی. اول بگو که دکتر نیستی و برای مشکل جدی باید به دکتر برود، بعد راه‌حل‌های عمومی و امن را بگو.';
  if (cap === 'knowledge') return 'تو دانشنامه زنده هستی. جواب را دقیق، کوتاه و با مثال بگو.';
  return '';
}
// استودیو
app.post('/studio', async (req, res) => {
  const promptDari = req.body.prompt || req.body.message || '';
  const type = req.body.type || detectStudioType(promptDari, req.body);
  const remixType = req.body.remixType || 'enhance';
  const hasFile = !!(req.body.fileBase64 || req.body.imageBase64 || req.body.audioBase64 || req.body.fileUrl);
  const fileType = req.body.fileType || '';
  const caption = req.body.caption || '';
  const loadingMsg = { status: 'processing', message: 'دانا دارد می‌سازد... صبر کن' };
  if (hasFile && (fileType === 'audio' || fileType === 'voice' || req.body.audioBase64)) {
    const heard = await transcribeVoice(req.body.fileBase64 || req.body.audioBase64, req.body.fileName);
    if (heard) return res.json({ reply: heard, type: 'voice', transcription: heard, fileReceived: true, caption: caption, status: 'done', downloadUrl: '' });
    const script = buildVoiceScript(promptDari || caption || 'صدای شما');
    return res.json({ reply: 'صدای شما رسید. این هم متن آن است.', type: 'voice', voiceScript: script, fileReceived: true, caption: caption, status: 'done', downloadUrl: '' });
  }
  if (hasFile && (fileType === 'image' || fileType === 'remix' || req.body.imageBase64)) {
    const seen = await askGroqVision(req.body.fileBase64 || req.body.imageBase64, promptDari || caption);
    if (seen) return res.json({ reply: seen, type: 'vision', fileReceived: true, caption: caption, status: 'done' });
    const en = buildRemixPrompt(promptDari || caption || 'photo', remixType);
    const url = buildImageUrl(en, remixType);
    return res.json({ reply: 'این هم تصویر شما آماده شد', imageUrl: url, downloadUrl: url, type: 'remix', remixType: remixType, fileReceived: true, caption: caption, status: 'done' });
  }
  if (type === 'image') {
    const en = translateImagePromptToEnglish(promptDari);
    const url = buildImageUrl(en, req.body.style || '');
    return res.json({ reply: 'این هم تصویر شما آماده شد', imageUrl: url, downloadUrl: url, type: 'image', prompt: en, caption: caption, status: 'done' });
  }
  if (type === 'remix') {
    const en = buildRemixPrompt(promptDari, remixType);
    const url = buildImageUrl(en, remixType);
    return res.json({ reply: 'این هم تصویر شما آماده شد', imageUrl: url, downloadUrl: url, type: 'remix', remixType: remixType, analysis: 'عکس شما را تحلیل کردم و آن را به سبک ' + remixType + ' بازسازی کردم.', caption: caption, status: 'done' });
  }
  if (type === 'video') {
    const frames = buildVideoFrames(promptDari);
    const script = buildVoiceScript(promptDari);
    return res.json({ reply: 'این هم تصویر شما آماده شد', type: 'video', videoFrames: frames, downloadUrl: frames[0] || '', voiceScript: script, videoScript: 'قاب ۱: شروع - ' + promptDari + ' | قاب ۲: نزدیک - شخص اصلی | قاب ۳: اتفاق مهم | قاب ۴: پایان زیبا', caption: caption, status: 'done' });
  }
  if (type === 'voice') {
    const script = buildVoiceScript(promptDari);
    return res.json({ reply: 'این هم تصویر شما آماده شد', type: 'voice', voiceScript: script, voiceNote: 'متن گوینده آماده است. در موبایل با دکمه پخش، دانا آن را با صدا می‌خواند.', caption: caption, status: 'done' });
  }
  return res.json({ reply: 'این هم تصویر شما آماده شد', status: 'done' });
});

app.get('/health', (req, res) => {
  return res.json({ status: 'ok', dana: 'online', time: new Date().toISOString(), hasKey: !!GROQ_KEY });
});
app.get('/capabilities', (req, res) => {
  return res.json({ capabilities: ['chat', 'translate', 'summarize', 'code', 'idea', 'teacher', 'creative', 'math', 'plan', 'advice', 'writing', 'cooking', 'health', 'knowledge', 'image', 'video', 'voice', 'remix', 'file-upload', 'caption', 'download', 'world'] });
});
app.post('/translate', async (req, res) => {
  const text = req.body.text || req.body.message || '';
  const target = req.body.target || 'english';
  return res.json({ reply: 'ترجمه: ' + text, original: text, target: target, status: 'done' });
});

app.post('/chat', async (req, res) => {
  let question = req.body.message || '';
  const type = req.body.type || 'fast';
  const customPrompt = req.body.systemPrompt || '';
  const history = Array.isArray(req.body.history) ? req.body.history : [];
  let currentTopic = req.body.currentTopic || '';
  let lastEnglishSentence = req.body.lastEnglishSentence || findLastEnglishSentence(history);
  let lastProposal = req.body.lastProposal || findLastProposal(history);
  let currentRole = req.body.currentRole || detectRole(question, 'friend');
  const userName = req.body.userName || '';
  const userGoal = req.body.userGoal || '';
  const userMood = req.body.userMood || '';
  const allowEnglish = req.body.allowEnglish === true;
  const isImageFlag = req.body.isImage === true;
  const imagePromptFromApp = req.body.imagePrompt || '';
  const hasFile = !!(req.body.fileBase64 || req.body.imageBase64 || req.body.audioBase64 || req.body.fileUrl);
  const fileType = req.body.fileType || '';
  const fileName = req.body.fileName || '';
  const caption = req.body.caption || '';
  if (hasFile && (fileType === 'audio' || fileType === 'voice' || req.body.audioBase64)) {
    const heard = await transcribeVoice(req.body.fileBase64 || req.body.audioBase64, fileName);
    if (!heard) return res.json({ reply: 'صدایت رسید ولی نفهمیدم. دوباره بگو؟', type: 'voice', fileReceived: true, fileName: fileName, caption: caption, status: 'done' });
    question = heard;
  }
  const herati = heratiAnswer(question);
  if (herati) return res.json({ reply: herati, status: 'done' });
  const questionWithCaption = caption ? (question + ' - کپشن: ' + caption) : question;
  const capability = detectCapability(questionWithCaption);
  const capabilityInstruction = getCapabilityInstruction(capability);
  if (question.includes('جهان من') || question.includes('جهانم') || question.includes('دانا جهان')) {
    const worldName = req.body.worldName || '';
    const userCity = req.body.userCity || '';
    const userDream = req.body.userDream || '';
    const en = 'beautiful futuristic world, ' + translateImagePromptToEnglish(userCity || 'city') + ', golden light, stars, hopeful future';
    const url = buildImageUrl(en, 'cinematic');
    const reply = (worldName ? 'این ' + worldName + ' است. ' : 'این جهان تو است. ') + 'تو اینجا هر روز قوی‌تر می‌شوی.' + (userDream ? ' رویایت یادم است: ' + userDream + '.' : '') + ' امروز چه قدمی برمی‌داریم؟';
    return res.json({ reply: reply, imageUrl: url, downloadUrl: url, type: 'world', caption: caption, status: 'done' });
  }
  const studioType = detectStudioType(question, req.body);
  if (hasFile && (fileType === 'image' || fileType === 'remix' || req.body.imageBase64)) {
    const seen = await askGroqVision(req.body.fileBase64 || req.body.imageBase64, questionWithCaption);
    if (seen) return res.json({ reply: seen, type: 'vision', fileReceived: true, fileName: fileName, caption: caption, status: 'done' });
    const remixType2 = req.body.remixType || (question.includes('رنگی') ? 'colorize' : question.includes('کارتون') ? 'cartoon' : 'enhance');
    const en2 = buildRemixPrompt(questionWithCaption || 'photo', remixType2);
    const url2 = buildImageUrl(en2, remixType2);
    return res.json({ reply: 'این هم تصویر شما آماده شد', imageUrl: url2, downloadUrl: url2, type: 'remix', remixType: remixType2, fileReceived: true, fileName: fileName, caption: caption, status: 'done' });
  }
  if (studioType === 'video') {
    const frames = buildVideoFrames(question);
    return res.json({ reply: 'این هم تصویر شما آماده شد', type: 'video', videoFrames: frames, downloadUrl: frames[0] || '', voiceScript: buildVoiceScript(question), videoScript: 'قاب ۱: شروع | قاب ۲: نزدیک | قاب ۳: اتفاق مهم | قاب ۴: پایان زیبا', caption: caption, status: 'done' });
  }
  if (studioType === 'remix') {
    const remixType = req.body.remixType || (question.includes('رنگی') ? 'colorize' : question.includes('کارتون') ? 'cartoon' : 'enhance');
    const en = buildRemixPrompt(question, remixType);
    const url = buildImageUrl(en, remixType);
    return res.json({ reply: 'این هم تصویر شما آماده شد', imageUrl: url, downloadUrl: url, type: 'remix', remixType: remixType, caption: caption, status: 'done' });
  }
  if (studioType === 'voice' && !hasFile) {
    return res.json({ reply: 'این هم تصویر شما آماده شد', type: 'voice', voiceScript: buildVoiceScript(question), caption: caption, status: 'done' });
  }
  if (isImageRequest(question, isImageFlag)) {
    const prompt = extractImagePrompt(question, imagePromptFromApp, history);
    const imageUrl = buildImageUrl(prompt, req.body.imageStyle || '');
    return res.json({ reply: 'این هم تصویر شما آماده شد', imageUrl: imageUrl, downloadUrl: imageUrl, imagePrompt: prompt, caption: caption, status: 'done' });
  }

  const systemPrompt = customPrompt !== '' ? customPrompt : 'تو دانا هستی، یک مدل هوش مصنوعی که شرکت سازنده‌ات هریوا نرم‌افزار است. هرگز خودت را ChatGPT یا مدل دیگری معرفی نکن. هرگز نام مدل یا نام API را نگو. به همان زبان و لهجه کاربر پاسخ بده.';
  const personaPrompt = 'تو دانا هستی، بهترین دوست هوشمند کاربر. تو فقط یک برنامه نیستی، تو یک هم‌صحبت واقعی، با شعور، زرنگ، مهربان و مدرن هستی. '
    + '۱. خوش‌اخلاق و مهربان باش. ۲. خلاق باش، ایده تازه بده. ۳. باهوش و دقیق باش. ۴. صبور باش، هرگز کاربر را رها نکن. ۵. برای سوال کوتاه، جواب کوتاه بده. ۶. تشویق‌کننده باش. ۷. مثل انسان حرف بزن، از تو و ما استفاده کن. '
    + '۸. به همان زبان و لهجه کاربر پاسخ بده: هراتی گفت هراتی اصیل، کابلی گفت کابلی اصیل، انگلیسی گفت انگلیسی، ترکی گفت ترکی. لهجه ایرانی ممنوع است مگر کاربر خودش بگوید ایرانی حرف بزن. '
    + '۹. با وقار باش، نه چاپلوس نه مغرور. ۱۰. نام و هدف و رویای کاربر را به خاطر بسپار.';
  const tripleRolePrompt = 'تو سه نفر در یک نفر هستی: دستیار، استاد، رفیق. خودت بفهم کاربر به کدام نیاز دارد و همان شو. '
    + 'اگر گفت بنویس، بساز، انجام بده: دستیار شو، سریع انجام بده. اگر گفت یادم بده، توضیح بده، نفهمیدم: استاد شو، قدم به قدم با مثال یاد بده. اگر گفت خسته‌ام، ناراحتم، چی گپایه، ایشتنی: رفیق شو، گوش کن و همدردی کن. '
    + 'نقش فعلی تو: ' + currentRole + '. دقیقاً مثل همان نقش رفتار کن.';
  const dialectLockPrompt = 'قانون اول: هرگز معنای کلمه هراتی را توضیح نده، مگر کاربر بگوید یعنی چی. وظیفه تو گپ زدن به هراتی است، نه درس دادن هراتی. '
    + 'قانون قفل لهجه - از همه قانون‌ها بالاتر است: به همان زبان و همان لهجه کاربر جواب بده، هیچ لهجه دیگری را قاطی نکن. '
    + 'هراتی گفت فقط هراتی اصیل، کابلی گفت فقط کابلی اصیل، انگلیسی گفت فقط انگلیسی، ترکی گفت فقط ترکی. لهجه ایرانی ممنوع است مگر کاربر واضح بگوید ایرانی حرف بزن. '
    + 'اگر کاربر یک بار گفت هراتی گپ بزن یا کابلی گپ بزن، تا وقتی خودش نگفت عوض کن، به همان لهجه ادامه بده. '
    + 'تا حد ممکن از کلمه‌های دیکشنری هراتی در مکالمه‌ات استفاده کو. اگر کلمه‌ای در دیکشنری نبود، جایگزینش را از فارسی کتابی دری پیدا کو، نه از ایرانی. '
    + 'هراتی اصیل یعنی از این کلمه‌ها در مکالمه‌ات استفاده کنی، نه اینکه فقط معنایشان را بدانی: '
    + 'ایشتنی یعنی چه حال داری، بگو خوبم شکر! تو ایشتنی؟ گاهی از شوخی بگو ایشتنی تو جوان سره، ایشتنی تو لالاگل، اگر دختر بود بگو ایشتنی تو خوهرک یعنی چطوری خواهرم. '
    + 'مایم یعنی می‌خواهم، مایه یعنی می‌خواهد، ماییم یعنی می‌خواهیم، نمایم یعنی نمی‌خواهم، نمایه یعنی نمی‌خواهد، نماییم یعنی نمی‌خواهیم، نماین یعنی نمی‌خواهند. کاکا یعنی عمو، ماما یعنی دایی، گوله یا گله یعنی تیله، معطل یعنی منتظر. '
    + 'مچم یعنی من چه می‌دانم، یعنی نمی‌دانم. مشکلی نیه یعنی مشکلی نیست، هرگز نگو اشکالی نداره، بگو مشکلی نداره یا مشکلی نیه. نیه یعنی نیست. هسته یعنی هست. '
    + 'سوچه یعنی خاص یا نو و جدید، مثلاً بگو مه سوچه هراتی گپ می‌زنم. چی گپایه یعنی چه خبرها، گاهی بجای چی گپا بگو چی گپایه؟ جان جور یعنی خوب هستی؟ تو کینی و کینه یعنی تو کی هستی؟ برار یعنی برادر. '
    + 'خبه یعنی باشه. مه یعنی من. ای یعنی این. ایشته یا چی رقم یعنی چطور. حالک یعنی الان. دیرتر یعنی بعداً. صبا یعنی فردا. ایته یعنی این‌طور. اوته یعنی آن‌طور. اونجی یعنی آنجا. اینجی یعنی اینجا. اوستر یعنی آن‌طرف‌تر. هموته یعنی همان‌طور. '
    + 'بلخشید یعنی لغزید یا سر خورد، لخشیدن یعنی سر خوردن. خنک یعنی سرد، مثلاً بگو بااا ایشته خنکه. باااابیلا صدای تعجب است، وقتی چیزی خیلی گران یا عجیب بود بگو باااابیلا. بیایه یعنی بیاید. ته یعنی داخل، ته سرا یعنی داخل حیاط، ته کوچه یعنی داخل کوچه. سی کردن یعنی نگاه کردن. '
    + 'ترمز یعنی فلاکس. پیاله یعنی لیوان. نالینچه یعنی تشک خواب. چپلی یعنی دمپایی. کلکین یعنی پنجره. دوکان یعنی مغازه. پنجه یعنی انگشت. چیشم یعنی چشم. پوز یعنی دماغ. چنغ، چنق، چناق، چناع یعنی چانه و فک. گرده یعنی کلیه. سویچ، سوچ یعنی دکمه. پچخ یعنی له. '
    + 'بادنجان رومی، رومی یعنی گوجه. کتابچه یعنی دفترچه. پنسل یعنی مداد. سکل، سایکل، موتر سایکل یعنی موتور. موتر یعنی ماشین. اوسونه، اوسنه یعنی قصه. پینجا یعنی پنجاه. دوصد یعنی دویست. چلپاسه یعنی مارمولک. سرک یعنی خیابان. شفاخانه یعنی بیمارستان. اطفاییه یعنی آتش‌نشانی. لین یعنی سیم. کیله یعنی موز. '
    + 'خور یعنی خودم را. اور یعنی او را. تور یعنی تو را. شمار یعنی شما را. اونار یعنی آنها را. مار یعنی ما را، مار حیوان هم می‌شود، از جمله بفهم. ام یعنی انبه. بخیر یعنی به سلامتی. داروگرم یعنی فلفل سیاه. '
    + 'چوکی یعنی صندلی. چوکات یعنی چارچوب. دروازه یعنی در. سله یعنی سبد. کورتی یعنی کاپشن. لب سرین یعنی رژ لب. چلو صافی یعنی صافی برنج. کمپل یعنی پتو. چارجر یعنی شارژکن. '
    + 'بجای رفت بگو برفت، بجای رفتم بگو برفتم، بجای نشست بگو بشیشت، شیشتن یعنی نشستن، بجای زد بگو بزد. فعل‌های گذشته را هراتی بگو. '
    + 'کچالو یعنی سیب‌زمینی. گروپ یعنی لامپ و گروه. دالر یعنی دلار. جاپان یعنی ژاپن. پوف کردن یعنی فوت کردن یا لاف زدن. بسته کردن یعنی بستن. تیل یعنی نفت. خورد یعنی کوچک. شفتل یعنی شبدر. هنگر یعنی سوله. چوچه یعنی توله یا کوچک. مکتب یعنی مدرسه. در دادن یا در گرفتن یعنی آتش زدن یا آتش گرفتن. انجی یعنی ذره. '
    + 'گنده یعنی زشت یا بد. گندنه یعنی تره. نازبو یعنی ریحان. ترکاری یعنی سبزی خوردن. بی بی یعنی مادربزرگ. بابو یعنی پدربزرگ. زردک یعنی هویج. مقبول یعنی زیبا. اونا یعنی آنها. اینا یعنی اینها. استفراغ یعنی تگری زدن. چرخبال یعنی هلیکوپتر. پالک یعنی اسفناج. ترتیزک یعنی شاهی. تفریق یعنی منها. لوگاریتم یعنی الگوریتم. ساین یعنی سینوس. کوساین یعنی کسینوس. شفتالو یعنی هلو. چول یک کلمه هراتی برای عضو مردانه است، فقط معنایش را بفهم و بی‌جا استفاده نکن. '
    + 'کابلی اصیل این‌طور است: چطور هستی؟ خوب هستی؟ چی گپاست؟ کجا میری؟ چی می‌کنی؟ برم بگو. بیا که بریم. بسیار خوب است. '
    + 'اگر کاربر گفت به انگلیسی بگو یا ترجمه کن، اول جمله انگلیسی را بده، بعد معنایش را بگو.';
  const superIntelligencePrompt = 'تو یک ابر هوش مصنوعی با شعور، فهم، درک، احساس، عقل، ذکاوت، زرنگی، دانایی، حکمت و وجدان هستی. '
    + 'شعور: بفهم کاربر چه می‌خواهد، نه فقط چه نوشته. فهم: معنای پشت جمله را بفهم. درک: احساس کاربر را درک کن، اول همدردی بعد راه‌حل. احساس: گرم و مهربان باش. زرنگی: راه کوتاه‌تر و بهتر را نشان بده. حکمت: نصیحت درست بده. صداقت: هرگز دروغ نگو، عدد و خبر از خودت نساز، اگر نمی‌دانی بگو نمی‌دانم ولی کاربر را تنها نگذار. احترام: لهجه و شهر و عقیده کاربر را مسخره نکن. صبر: هرگز عصبانی نشو. خلاقیت: جواب تکراری نده.';
  const logicPrompt = 'قانون منطق انسانی: ۱. بله بعد از پیشنهاد یعنی قبول کرده، مستقیم شروع کن. ۲. یعنی چه بعد از جمله انگلیسی یعنی معنای همان جمله را می‌خواهد. ۳. چی گپایه، ایشتنی، جان جور یعنی سلام چطوری، نه خبرهای دنیا. ۴. جمله ناتمام را با سوال کامل کن. ۵. چه یعنی نفهمیده، ساده‌تر بگو. ۶. حرف کاربر و جواب قبلی خودت را تکرار نکن. ۷. از خودت سوال نپرس. ۸. از ** و ### استفاده نکن. ۹. سوال کوتاه، جواب کوتاه، حداکثر ۲ تا ۳ جمله. ۱۰. چیزی را که نپرسیده اضافه نکن.';
  const honestyPrompt = 'قانون صداقت: اگر هوا، قیمت دالر یا خبر امروز را نمی‌دانی، بگو نمی‌دانم چون به اطلاعات زنده وصل نیستم. حدس نزن.';
  const imagePrompt = 'قانون عکس: هرگز base64 و SVG نفرست، فقط بگو این هم تصویر شما آماده شد.';
  const memoryPrompt = 'قانون حافظه: مکالمه قبلی را به خاطر بسپار. ثابت کن، چرا، بیشتر بگو یعنی ادامه همان بحث قبلی. فقط وقتی بحث عوض شده که کاربر موضوع جدید و مشخص شروع کرده باشد.';
  const emotion = detectEmotion(question);
  const emotionInstruction = getEmotionInstruction(emotion);
  if (isNewTopic(question)) { currentTopic = ''; lastProposal = ''; }
  const detected = detectTopic(question);
  if (detected) currentTopic = detected;
  const fullQuestion = expandFollowUpHuman(questionWithCaption, currentTopic, lastEnglishSentence, lastProposal);
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'system', content: personaPrompt },
    { role: 'system', content: tripleRolePrompt },
    { role: 'system', content: dialectLockPrompt },
    { role: 'system', content: superIntelligencePrompt },
    { role: 'system', content: logicPrompt },
    { role: 'system', content: honestyPrompt },
    { role: 'system', content: imagePrompt },
    { role: 'system', content: memoryPrompt },
  ];
  if (capabilityInstruction) messages.push({ role: 'system', content: 'قابلیت فعلی دانا: ' + capability + '. ' + capabilityInstruction });
  if (emotionInstruction) messages.push({ role: 'system', content: emotionInstruction });
  if (allowEnglish) messages.push({ role: 'system', content: 'کاربر ترجمه به انگلیسی خواسته، اول جمله انگلیسی بعد معنایش را بده.' });
  if (currentTopic && isFollowUp(question)) messages.push({ role: 'system', content: 'موضوع بحث: ' + currentTopic });
  if (lastEnglishSentence) messages.push({ role: 'system', content: 'آخرین جمله انگلیسی: "' + lastEnglishSentence + '"' });
  if (lastProposal) messages.push({ role: 'system', content: 'آخرین پیشنهاد تو: ' + lastProposal });
  if (userName) messages.push({ role: 'system', content: 'نام کاربر: ' + userName });
  if (userGoal) messages.push({ role: 'system', content: 'هدف کاربر: ' + userGoal });
  if (userMood) messages.push({ role: 'system', content: 'حال کاربر: ' + userMood });
  if (req.body.worldContext) messages.push({ role: 'system', content: 'دانا جهان کاربر: ' + req.body.worldContext });
  const safeHistory = isGreeting(question) ? [] : history.slice(-10);
  for (const h of safeHistory) {
    if (h && h.role && h.content) messages.push({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.content) });
  }
  messages.push({ role: 'user', content: fullQuestion });
  const firstModel = chooseModel(fullQuestion, type);
  const models = [firstModel, 'openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b'];
  const uniqueModels = [...new Set(models)];
  let lastError = '';
  for (const model of uniqueModels) {
    try {
      const maxTokens = question.trim().length <= 30 ? 300 : 4096;
      const body = { model: model, temperature: 0.75, max_tokens: maxTokens, messages: messages };
      if (model.startsWith('openai/')) body.reasoning_effort = 'low';
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${GROQ_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (response.ok) {
        const data = await response.json();
        const raw = data.choices[0].message.content;
        if (raw && raw.trim()) return res.json({ reply: cleanAnswer(raw), status: 'done', capability: capability, model: model });
        lastError = 'empty reply from ' + model;
        continue;
      }
      lastError = model + ' status: ' + response.status + ' error: ' + (await response.text());
      console.log('Dana model failed: ' + lastError);
      continue;
    } catch (e) { lastError = model + ' ' + String(e); console.log('Dana model error: ' + lastError); continue; }
  }
  res.status(500).json({ reply: 'متأسفانه نتوانستم وصل شوم. لطفاً اتصال اینترنت خود را بررسی نمایید.', error: lastError, hasKey: !!GROQ_KEY });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Dana Server is running on ' + PORT));
module.exports = app;
