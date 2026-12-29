import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();

// Allow base64 image payloads up to 15 MB for webcam/uploaded product photos
app.use(express.json({ limit: '15mb' }));

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

let cachedAi: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAi;
}

// Allow cross-origin LAN requests from the Android APK to the desktop server
app.use('/api', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, visionConfigured: Boolean(process.env.GEMINI_API_KEY) });
});

app.get('/api/network-info', (_req, res) => {
  const interfaces = os.networkInterfaces();
  const lanIps: string[] = [];
  for (const name of Object.keys(interfaces)) {
    for (const info of interfaces[name] || []) {
      if (info && info.family === 'IPv4' && !info.internal) {
        lanIps.push(info.address);
      }
    }
  }
  const preferredHost = lanIps[0] || '127.0.0.1';
  res.json({ lanIps, port: PORT, preferredUrl: `http://${preferredHost}:${PORT}` });
});

app.post('/api/vision/scan-product', async (req, res) => {
  try {
    const { imageBase64, mimeType } = req.body ?? {};

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({ error: 'يرجى إرسال صورة صالحة للمنتج.' });
      return;
    }

    const normalizedMime =
      typeof mimeType === 'string' && ALLOWED_MIME_TYPES.has(mimeType.toLowerCase())
        ? mimeType.toLowerCase()
        : 'image/jpeg';

    // Strip data URL prefix if present
    const rawBase64 = imageBase64.includes(',')
      ? imageBase64.split(',')[1]
      : imageBase64;

    if (!rawBase64 || rawBase64.length < 100) {
      res.status(400).json({ error: 'بيانات الصورة غير مكتملة أو صغيرة جداً.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'خدمة تحليل الصور غير مفعلة حالياً لأن مفتاح API غير متوفر في بيئة الخادم.',
      });
      return;
    }

    const prompt = [
      'اقرأ عبوة المنتج في الصورة واستخرج بياناتها بدقة كـ JSON فقط:',
      '- barcode: جميع أرقام الباركود المطبوع أسفل الخطوط (EAN-13 / EAN-8 / UPC-A / Code128) أرقام فقط بدون مسافات أو شرطات؛ إن لم تكن الأرقام مقروءة بوضوح أرجع "".',
      '- name: اسم المنتج الكامل بالعربية مع العلامة التجارية (مثل: شيبس ماستر، نسكافيه جولد، حليب مراعي، تونا ريو ماري).',
      '- size: الوزن الصافي أو الحجم أو العدد بدقة كما يظهر على العبوة (مثل: 200غ، 1 كغ، 330 مل، 1.5 لتر، 12 قطعة). إن وُجد وزن صافي ووزن مصفى اكتب الوزن الصافي هنا والمصفى في details.',
      '- flavor: النكهة أو الرائحة أو الصنف فقط إن وجدت فعلياً على العبوة (مثل: ملح وخل، مانجو، شوكولاتة) وإلا "".',
      '- category: اختر الأنسب من: مشروبات وعصائر، سناكس وشيبس، ألبان وأجبان، مواد غذائية، معلبات، حلويات وبسكويت، منظفات وعناية، مخبوزات، مجمدات، أخرى.',
      '- details: تفاصيل إضافية مهمة ومختصرة من العبوة (مثل: بلد المنشأ، تحميص وسط، قليل الدسم، بدون سكر، وزن مصفى 130غ، عدد القطع الداخلية، تاريخ الانتهاء إن كان واضحاً).',
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: 'image',
          mime_type: normalizedMime,
          data: rawBase64,
        },
        {
          type: 'text',
          text: prompt,
        },
      ],
      system_instruction:
        'أنت قارئ منتجات سوبر ماركت فوري ودقيق (عربي/إنجليزي/فرنسي). أرجع JSON فقط مطابق للمخطط بدون أي نص إضافي وبدون تخمين أرقام غير واضحة.',
      generation_config: {
        thinking_level: 'low',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            barcode: {
              type: 'string',
              description: 'Barcode digits only if clearly readable, otherwise empty string.',
            },
            name: {
              type: 'string',
              description: 'Full product name and brand in Arabic.',
            },
            size: {
              type: 'string',
              description: 'Exact net weight, volume, or count (e.g. 200غ, 1 كغ, 330 مل, 12 قطعة).',
            },
            flavor: {
              type: 'string',
              description: 'Product flavor or variant if present, otherwise empty string.',
            },
            category: {
              type: 'string',
              description: 'Best matching store category in Arabic.',
            },
            details: {
              type: 'string',
              description: 'Concise extra package details such as origin, drained weight, roast, or pack notes.',
            },
          },
          required: ['barcode', 'name', 'size', 'flavor', 'category', 'details'],
        },
      },
      store: false,
    });

    const rawText = interaction.output_text?.trim() || '{}';
    let parsed: {
      name?: string;
      flavor?: string;
      size?: string;
      barcode?: string;
      category?: string;
      details?: string;
      notes?: string;
    };

    try {
      parsed = JSON.parse(rawText);
    } catch {
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        res.status(502).json({ error: 'تعذر قراءة استجابة تحليل الصورة. يرجى المحاولة بصورة أوضح.' });
        return;
      }
      parsed = JSON.parse(jsonMatch[0]);
    }

    const cleanBarcode = typeof parsed.barcode === 'string'
      ? parsed.barcode.replace(/[^\d]/g, '')
      : '';

    res.json({
      name: typeof parsed.name === 'string' ? parsed.name.trim() : '',
      flavor: typeof parsed.flavor === 'string' ? parsed.flavor.trim() : '',
      size: typeof parsed.size === 'string' ? parsed.size.trim() : '',
      barcode: cleanBarcode.length >= 6 ? cleanBarcode : '',
      category: typeof parsed.category === 'string' && parsed.category.trim()
        ? parsed.category.trim()
        : 'أخرى',
      details: typeof parsed.details === 'string' ? parsed.details.trim() : '',
      notes: typeof parsed.notes === 'string' ? parsed.notes.trim() : '',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Vision API Error]:', message);

    if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID') || message.includes('403')) {
      res.status(403).json({
        error: 'تعذر المصادقة مع خدمة الذكاء الاصطناعي. يرجى التحقق من مفتاح API في إعدادات المشروع.',
      });
      return;
    }

    if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
      res.status(429).json({
        error: 'تم تجاوز حد الطلبات المؤقت لخدمة تحليل الصور. يرجى المحاولة بعد قليل.',
      });
      return;
    }

    res.status(500).json({
      error: 'حدث خطأ أثناء تحليل صورة المنتج. يمكنك المحاولة مرة أخرى أو إدخال البيانات يدوياً.',
    });
  }
});

// ---- Real-Time Mobile <-> Desktop Sync Engine (Room-Isolated SSE) ----
interface SyncProductPayload {
  clientEventId: string;
  barcode: string;
  barcodeStatus?: 'verified' | 'pending_barcode' | 'generated';
  name: string;
  flavor: string;
  size: string;
  details?: string;
  category: string;
  stock: number;
  costPrice: number;
  costCurrency: 'USD' | 'LBP';
  salePrice: number;
  saleCurrency: 'USD' | 'LBP';
  matchedProductId?: string;
  keepPricing?: boolean;
  receivedAt: number;
}

interface CatalogProductSummary {
  id: string;
  barcode: string;
  name: string;
  flavor: string;
  size: string;
  category: string;
  stock: number;
  costPrice: number;
  costCurrency: 'USD' | 'LBP';
  salePrice: number;
  saleCurrency: 'USD' | 'LBP';
}

interface SyncClient {
  id: string;
  role: 'desktop' | 'mobile';
  res: express.Response;
}

interface SyncRoom {
  clients: Map<string, SyncClient>;
  lastHttpDesktop: number;
  lastHttpMobile: number;
  pendingProducts: SyncProductPayload[];
  catalog: CatalogProductSummary[];
  seenEventIds: Set<string>;
  lastActivity: number;
}

const syncRooms = new Map<string, SyncRoom>();
const MAX_ROOMS = 500;
const MAX_PENDING_PER_ROOM = 100;
const HTTP_PRESENCE_TTL_MS = 12_000;

function sanitizeRoomId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
}

function getOrCreateRoom(roomId: string): SyncRoom {
  let room = syncRooms.get(roomId);
  if (!room) {
    if (syncRooms.size >= MAX_ROOMS) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [k, r] of syncRooms.entries()) {
        if (r.clients.size === 0 && r.lastActivity < oldestTime) {
          oldestTime = r.lastActivity;
          oldestKey = k;
        }
      }
      if (oldestKey) syncRooms.delete(oldestKey);
    }
    room = {
      clients: new Map(),
      lastHttpDesktop: 0,
      lastHttpMobile: 0,
      pendingProducts: [],
      catalog: [],
      seenEventIds: new Set(),
      lastActivity: Date.now(),
    };
    syncRooms.set(roomId, room);
  }
  room.lastActivity = Date.now();
  return room;
}

function getRoomPresence(room: SyncRoom) {
  let desktopCount = 0;
  let mobileCount = 0;
  for (const client of room.clients.values()) {
    if (client.role === 'desktop') desktopCount += 1;
    else mobileCount += 1;
  }
  const now = Date.now();
  if (desktopCount === 0 && now - room.lastHttpDesktop < HTTP_PRESENCE_TTL_MS) {
    desktopCount = 1;
  }
  if (mobileCount === 0 && now - room.lastHttpMobile < HTTP_PRESENCE_TTL_MS) {
    mobileCount = 1;
  }
  return { desktopCount, mobileCount };
}

function writeSseEvent(res: express.Response, eventName: string, data: unknown) {
  try {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // Ignore writes to closed sockets
  }
}

function broadcastPresence(room: SyncRoom) {
  const presence = getRoomPresence(room);
  for (const client of room.clients.values()) {
    writeSseEvent(client.res, 'presence', presence);
  }
}

app.get('/api/sync/stream', (req, res) => {
  const roomId = sanitizeRoomId(req.query.room);
  const role: 'desktop' | 'mobile' = req.query.role === 'mobile' ? 'mobile' : 'desktop';

  if (roomId.length < 4) {
    res.status(400).json({ error: 'رمز الربط غير صالح.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const room = getOrCreateRoom(roomId);
  const clientId = `${role}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  room.clients.set(clientId, { id: clientId, role, res });

  const presence = getRoomPresence(room);
  writeSseEvent(res, 'init', {
    roomId,
    presence,
    pendingProducts: role === 'desktop' ? room.pendingProducts : [],
    catalog: role === 'mobile' ? room.catalog : [],
  });
  broadcastPresence(room);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    room.clients.delete(clientId);
    room.lastActivity = Date.now();
    broadcastPresence(room);
  });
});

app.post('/api/sync/catalog', (req, res) => {
  const roomId = sanitizeRoomId(req.body?.room);
  if (roomId.length < 4) {
    res.status(400).json({ error: 'رمز الربط غير صالح.' });
    return;
  }
  const incoming = Array.isArray(req.body?.catalog) ? req.body.catalog : [];
  const room = getOrCreateRoom(roomId);
  room.catalog = incoming.slice(0, 5000).map((item: Record<string, unknown>) => ({
    id: typeof item.id === 'string' ? item.id.slice(0, 80) : '',
    barcode: typeof item.barcode === 'string' ? item.barcode.trim().slice(0, 64) : '',
    name: typeof item.name === 'string' ? item.name.trim().slice(0, 140) : '',
    flavor: typeof item.flavor === 'string' ? item.flavor.trim().slice(0, 100) : '',
    size: typeof item.size === 'string' ? item.size.trim().slice(0, 60) : '',
    category: typeof item.category === 'string' ? item.category.trim().slice(0, 60) : 'أخرى',
    stock: Math.max(0, Math.round(Number(item.stock) || 0)),
    costPrice: Math.max(0, Number(item.costPrice) || 0),
    costCurrency: item.costCurrency === 'LBP' ? 'LBP' : 'USD',
    salePrice: Math.max(0, Number(item.salePrice) || 0),
    saleCurrency: item.saleCurrency === 'LBP' ? 'LBP' : 'USD',
  }));
  room.lastActivity = Date.now();

  // Push fresh catalog to connected mobile scanners in real time
  for (const client of room.clients.values()) {
    if (client.role === 'mobile') {
      writeSseEvent(client.res, 'catalog:updated', { catalog: room.catalog });
    }
  }
  res.json({ ok: true, count: room.catalog.length });
});

app.get('/api/sync/status', (req, res) => {
  const roomId = sanitizeRoomId(req.query.room);
  if (roomId.length < 4) {
    res.status(400).json({ error: 'رمز الربط غير صالح.' });
    return;
  }
  const room = syncRooms.get(roomId);
  if (!room) {
    res.json({ roomId, desktopCount: 0, mobileCount: 0, pendingCount: 0 });
    return;
  }
  const presence = getRoomPresence(room);
  res.json({
    roomId,
    ...presence,
    pendingCount: room.pendingProducts.length,
  });
});

app.get('/api/sync/poll', (req, res) => {
  const roomId = sanitizeRoomId(req.query.room);
  const role: 'desktop' | 'mobile' = req.query.role === 'mobile' ? 'mobile' : 'desktop';
  if (roomId.length < 4) {
    res.status(400).json({ error: 'رمز الربط غير صالح.' });
    return;
  }
  const room = getOrCreateRoom(roomId);
  if (role === 'desktop') room.lastHttpDesktop = Date.now();
  else room.lastHttpMobile = Date.now();
  const presence = getRoomPresence(room);
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    roomId,
    presence,
    pendingProducts: role === 'desktop' ? room.pendingProducts : [],
    catalog: role === 'mobile' ? room.catalog : [],
  });
});

app.post('/api/sync/products', (req, res) => {
  const roomId = sanitizeRoomId(req.body?.room);
  if (roomId.length < 4) {
    res.status(400).json({ error: 'رمز الربط مع الكمبيوتر غير صالح.' });
    return;
  }

  const raw = req.body?.product ?? {};
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 140) : '';
  if (!name) {
    res.status(400).json({ error: 'يرجى إدخال اسم المنتج قبل الإرسال.' });
    return;
  }

  const keepPricing = Boolean(raw.keepPricing);
  const salePrice = Number(raw.salePrice);
  if (!keepPricing && (!Number.isFinite(salePrice) || salePrice <= 0)) {
    res.status(400).json({ error: 'يرجى إدخال سعر بيع صحيح أكبر من صفر.' });
    return;
  }

  const clientEventId =
    typeof req.body?.clientEventId === 'string' && req.body.clientEventId.trim()
      ? req.body.clientEventId.trim().slice(0, 80)
      : `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const room = getOrCreateRoom(roomId);

  // Idempotency guard against duplicate retries
  if (room.seenEventIds.has(clientEventId)) {
    const presence = getRoomPresence(room);
    res.json({ ok: true, duplicate: true, deliveredToDesktop: presence.desktopCount > 0, eventId: clientEventId });
    return;
  }

  const barcodeStatus =
    raw.barcodeStatus === 'pending_barcode' || raw.barcodeStatus === 'generated'
      ? raw.barcodeStatus
      : 'verified';

  const eventPayload: SyncProductPayload = {
    clientEventId,
    barcode: typeof raw.barcode === 'string' ? raw.barcode.trim().slice(0, 64) : '',
    barcodeStatus,
    name,
    flavor: typeof raw.flavor === 'string' ? raw.flavor.trim().slice(0, 100) : '',
    size: typeof raw.size === 'string' ? raw.size.trim().slice(0, 60) : '',
    details: typeof raw.details === 'string' ? raw.details.trim().slice(0, 200) : '',
    category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim().slice(0, 60) : 'أخرى',
    stock: Math.max(0, Math.round(Number(raw.stock) || 0)),
    costPrice: Math.max(0, Number(raw.costPrice) || 0),
    costCurrency: raw.costCurrency === 'LBP' ? 'LBP' : 'USD',
    salePrice: Number.isFinite(salePrice) && salePrice > 0 ? salePrice : 0,
    saleCurrency: raw.saleCurrency === 'LBP' ? 'LBP' : 'USD',
    matchedProductId: typeof raw.matchedProductId === 'string' ? raw.matchedProductId.slice(0, 80) : undefined,
    keepPricing,
    receivedAt: Date.now(),
  };

  room.seenEventIds.add(clientEventId);
  if (room.seenEventIds.size > 500) {
    const first = room.seenEventIds.values().next().value;
    if (first) room.seenEventIds.delete(first);
  }

  room.pendingProducts.push(eventPayload);
  if (room.pendingProducts.length > MAX_PENDING_PER_ROOM) {
    room.pendingProducts.shift();
  }

  // Broadcast immediately to all desktop clients in this room
  let deliveredCount = 0;
  for (const client of room.clients.values()) {
    if (client.role === 'desktop') {
      writeSseEvent(client.res, 'product:incoming', eventPayload);
      deliveredCount += 1;
    }
  }

  res.json({
    ok: true,
    duplicate: false,
    deliveredToDesktop: deliveredCount > 0,
    desktopCount: deliveredCount,
    eventId: clientEventId,
  });
});

app.post('/api/sync/ack', (req, res) => {
  const roomId = sanitizeRoomId(req.body?.room);
  const eventIds = Array.isArray(req.body?.eventIds) ? req.body.eventIds : [];
  if (roomId.length < 4 || eventIds.length === 0) {
    res.json({ ok: true });
    return;
  }
  const room = syncRooms.get(roomId);
  if (room) {
    const ackSet = new Set(eventIds.filter((id: unknown): id is string => typeof id === 'string'));
    room.pendingProducts = room.pendingProducts.filter((p) => !ackSet.has(p.clientEventId));
    room.lastActivity = Date.now();
  }
  res.json({ ok: true });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const enableHmr = process.env.ENABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: enableHmr ? { server: httpServer } : false,
        ws: enableHmr ? undefined : false,
        watch: enableHmr ? {} : null,
      },
      appType: 'spa',
    });
    if (!enableHmr) {
      app.get('/@vite/client', async (req, res, next) => {
        try {
          const result = await vite.transformRequest(req.originalUrl || '/@vite/client');
          if (!result?.code) {
            next();
            return;
          }
          const patched = result.code
            .replace(
              /transport\.connect\(createHMRHandler\(handleMessage\)\);?/,
              '/* HMR disabled: WebSocket connection skipped */'
            )
            .replace(
              /throw new SendBeforeConnectError\(["']send was called before connect["']\);?/,
              'return;'
            )
            .replace(
              /throw new SendBeforeConnectError\(["']invoke was called before connect["']\);?/,
              'return undefined;'
            )
            .replace(
              /wsTransport\.send\(data\);?/,
              '/* HMR disabled: skipped send */'
            );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.send(patched);
        } catch {
          next();
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'المسار غير موجود' });
          return;
        }
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Raseed POS server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
