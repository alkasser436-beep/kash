const { app, BrowserWindow, shell } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
};

const HTTP_PRESENCE_TTL_MS = 12000;
const MAX_PENDING_PER_ROOM = 100;
const syncRooms = new Map();

function sanitizeRoomId(raw) {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
}

function getOrCreateRoom(roomId) {
  let room = syncRooms.get(roomId);
  if (!room) {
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

function getRoomPresence(room) {
  let desktopCount = 0;
  let mobileCount = 0;
  for (const client of room.clients.values()) {
    if (client.role === 'desktop') desktopCount += 1;
    else mobileCount += 1;
  }
  const now = Date.now();
  if (desktopCount === 0 && now - room.lastHttpDesktop < HTTP_PRESENCE_TTL_MS) desktopCount = 1;
  if (mobileCount === 0 && now - room.lastHttpMobile < HTTP_PRESENCE_TTL_MS) mobileCount = 1;
  return { desktopCount, mobileCount };
}

function writeSseEvent(res, eventName, data) {
  try {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // Ignore closed sockets
  }
}

function broadcastPresence(room) {
  const presence = getRoomPresence(room);
  for (const client of room.clients.values()) {
    writeSseEvent(client.res, 'presence', presence);
  }
}

function getLanIps() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const info of interfaces[name] || []) {
      if (info && info.family === 'IPv4' && !info.internal) {
        ips.push(info.address);
      }
    }
  }
  return ips;
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, status, data) {
  setCorsHeaders(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 16 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

async function handleVisionScan(body) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return {
      status: 503,
      data: {
        error:
          'تحليل الصور الذكي غير مفعّل محلياً بدون مفتاح GEMINI_API_KEY. يمكنك إدخال البيانات أو قراءة الباركود محلياً يدوياً.',
      },
    };
  }

  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType : 'image/jpeg';
  const rawBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
  if (!rawBase64 || rawBase64.length < 100) {
    return { status: 400, data: { error: 'يرجى إرسال صورة صالحة للمنتج.' } };
  }

  const prompt = [
    'اقرأ عبوة المنتج في الصورة واستخرج بياناتها بدقة كـ JSON فقط:',
    '- barcode: جميع أرقام الباركود المطبوع أسفل الخطوط (EAN-13 / EAN-8 / UPC-A / Code128) أرقام فقط بدون مسافات؛ إن لم تكن واضحة أرجع "".',
    '- name: اسم المنتج الكامل بالعربية مع العلامة التجارية.',
    '- size: الوزن الصافي أو الحجم أو العدد بدقة (مثل: 200غ، 1 كغ، 330 مل، 1.5 لتر، 12 قطعة).',
    '- flavor: النكهة أو الصنف فقط إن وجدت فعلياً وإلا "".',
    '- category: اختر الأنسب من: مشروبات وعصائر، سناكس وشيبس، ألبان وأجبان، مواد غذائية، معلبات، حلويات وبسكويت، منظفات وعناية، مخبوزات، مجمدات، أخرى.',
    '- details: تفاصيل إضافية مهمة ومختصرة (بلد المنشأ، تحميص وسط، قليل الدسم، بدون سكر، وزن مصفى، عدد القطع الداخلية).',
    '- notes: "".',
  ].join('\n');

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { inlineData: { mimeType, data: rawBase64 } },
                { text: prompt },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            maxOutputTokens: 320,
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      }
    );

    if (!response.ok) {
      return { status: 502, data: { error: 'تعذر تحليل الصورة حالياً. يمكنك إدخال البيانات يدوياً.' } };
    }
    const payload = await response.json();
    const rawText =
      payload?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '{}';
    let parsed = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const m = rawText.match(/\{[\s\S]*\}/);
      parsed = m ? JSON.parse(m[0]) : {};
    }
    const cleanBarcode = typeof parsed.barcode === 'string' ? parsed.barcode.replace(/[^\d]/g, '') : '';
    return {
      status: 200,
      data: {
        name: typeof parsed.name === 'string' ? parsed.name.trim() : '',
        flavor: typeof parsed.flavor === 'string' ? parsed.flavor.trim() : '',
        size: typeof parsed.size === 'string' ? parsed.size.trim() : '',
        barcode: cleanBarcode.length >= 6 ? cleanBarcode : '',
        category: typeof parsed.category === 'string' && parsed.category.trim() ? parsed.category.trim() : 'أخرى',
        details: typeof parsed.details === 'string' ? parsed.details.trim() : '',
        notes: typeof parsed.notes === 'string' ? parsed.notes.trim() : '',
      },
    };
  } catch {
    return { status: 500, data: { error: 'حدث خطأ أثناء الاتصال بخدمة تحليل الصور.' } };
  }
}

function startLocalServer(distDir) {
  return new Promise((resolve, reject) => {
    let activePort = 3000;

    const server = http.createServer(async (req, res) => {
      const method = req.method || 'GET';
      const parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${activePort}`);
      const pathname = decodeURIComponent(parsedUrl.pathname);

      if (pathname.startsWith('/api/') && method === 'OPTIONS') {
        setCorsHeaders(res);
        res.writeHead(204);
        res.end();
        return;
      }

      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          mode: 'electron-desktop',
          visionConfigured: Boolean(process.env.GEMINI_API_KEY),
        });
        return;
      }

      if (pathname === '/api/network-info' && method === 'GET') {
        const lanIps = getLanIps();
        const preferredHost = lanIps[0] || '127.0.0.1';
        sendJson(res, 200, {
          lanIps,
          port: activePort,
          preferredUrl: `http://${preferredHost}:${activePort}`,
        });
        return;
      }

      if (pathname === '/api/vision/scan-product' && method === 'POST') {
        try {
          const body = await readJsonBody(req);
          const result = await handleVisionScan(body);
          sendJson(res, result.status, result.data);
        } catch {
          sendJson(res, 400, { error: 'طلب غير صالح.' });
        }
        return;
      }

      if (pathname === '/api/sync/stream' && method === 'GET') {
        const roomId = sanitizeRoomId(parsedUrl.searchParams.get('room'));
        const role = parsedUrl.searchParams.get('role') === 'mobile' ? 'mobile' : 'desktop';
        if (roomId.length < 4) {
          sendJson(res, 400, { error: 'رمز الربط غير صالح.' });
          return;
        }
        setCorsHeaders(res);
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        const room = getOrCreateRoom(roomId);
        const clientId = `${role}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        room.clients.set(clientId, { id: clientId, role, res });
        writeSseEvent(res, 'init', {
          roomId,
          presence: getRoomPresence(room),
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
          broadcastPresence(room);
        });
        return;
      }

      if (pathname === '/api/sync/poll' && method === 'GET') {
        const roomId = sanitizeRoomId(parsedUrl.searchParams.get('room'));
        const role = parsedUrl.searchParams.get('role') === 'mobile' ? 'mobile' : 'desktop';
        if (roomId.length < 4) {
          sendJson(res, 400, { error: 'رمز الربط غير صالح.' });
          return;
        }
        const room = getOrCreateRoom(roomId);
        if (role === 'desktop') room.lastHttpDesktop = Date.now();
        else room.lastHttpMobile = Date.now();
        sendJson(res, 200, {
          roomId,
          presence: getRoomPresence(room),
          pendingProducts: role === 'desktop' ? room.pendingProducts : [],
          catalog: role === 'mobile' ? room.catalog : [],
        });
        return;
      }

      if (pathname === '/api/sync/status' && method === 'GET') {
        const roomId = sanitizeRoomId(parsedUrl.searchParams.get('room'));
        const room = syncRooms.get(roomId);
        if (!room) {
          sendJson(res, 200, { roomId, desktopCount: 0, mobileCount: 0, pendingCount: 0 });
          return;
        }
        sendJson(res, 200, {
          roomId,
          ...getRoomPresence(room),
          pendingCount: room.pendingProducts.length,
        });
        return;
      }

      if (pathname === '/api/sync/catalog' && method === 'POST') {
        try {
          const body = await readJsonBody(req);
          const roomId = sanitizeRoomId(body.room);
          if (roomId.length < 4) {
            sendJson(res, 400, { error: 'رمز الربط غير صالح.' });
            return;
          }
          const incoming = Array.isArray(body.catalog) ? body.catalog : [];
          const room = getOrCreateRoom(roomId);
          room.catalog = incoming.slice(0, 5000);
          for (const client of room.clients.values()) {
            if (client.role === 'mobile') {
              writeSseEvent(client.res, 'catalog:updated', { catalog: room.catalog });
            }
          }
          sendJson(res, 200, { ok: true, count: room.catalog.length });
        } catch {
          sendJson(res, 400, { error: 'طلب غير صالح.' });
        }
        return;
      }

      if (pathname === '/api/sync/products' && method === 'POST') {
        try {
          const body = await readJsonBody(req);
          const roomId = sanitizeRoomId(body.room);
          if (roomId.length < 4) {
            sendJson(res, 400, { error: 'رمز الربط غير صالح.' });
            return;
          }
          const raw = body.product || {};
          const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 140) : '';
          if (!name) {
            sendJson(res, 400, { error: 'يرجى إدخال اسم المنتج قبل الإرسال.' });
            return;
          }
          const clientEventId =
            typeof body.clientEventId === 'string' && body.clientEventId.trim()
              ? body.clientEventId.trim().slice(0, 80)
              : `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          const room = getOrCreateRoom(roomId);
          if (room.seenEventIds.has(clientEventId)) {
            const presence = getRoomPresence(room);
            sendJson(res, 200, { ok: true, duplicate: true, deliveredToDesktop: presence.desktopCount > 0, eventId: clientEventId });
            return;
          }
          const eventPayload = {
            clientEventId,
            barcode: typeof raw.barcode === 'string' ? raw.barcode.trim().slice(0, 64) : '',
            barcodeStatus:
              raw.barcodeStatus === 'pending_barcode' || raw.barcodeStatus === 'generated'
                ? raw.barcodeStatus
                : 'verified',
            name,
            flavor: typeof raw.flavor === 'string' ? raw.flavor.trim().slice(0, 100) : '',
            size: typeof raw.size === 'string' ? raw.size.trim().slice(0, 60) : '',
            details: typeof raw.details === 'string' ? raw.details.trim().slice(0, 200) : '',
            category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim().slice(0, 60) : 'أخرى',
            stock: Math.max(0, Math.round(Number(raw.stock) || 0)),
            costPrice: Math.max(0, Number(raw.costPrice) || 0),
            costCurrency: raw.costCurrency === 'LBP' ? 'LBP' : 'USD',
            salePrice: Math.max(0, Number(raw.salePrice) || 0),
            saleCurrency: raw.saleCurrency === 'LBP' ? 'LBP' : 'USD',
            matchedProductId: typeof raw.matchedProductId === 'string' ? raw.matchedProductId.slice(0, 80) : undefined,
            keepPricing: Boolean(raw.keepPricing),
            receivedAt: Date.now(),
          };
          room.seenEventIds.add(clientEventId);
          room.pendingProducts.push(eventPayload);
          if (room.pendingProducts.length > MAX_PENDING_PER_ROOM) room.pendingProducts.shift();
          let deliveredCount = 0;
          for (const client of room.clients.values()) {
            if (client.role === 'desktop') {
              writeSseEvent(client.res, 'product:incoming', eventPayload);
              deliveredCount += 1;
            }
          }
          sendJson(res, 200, {
            ok: true,
            duplicate: false,
            deliveredToDesktop: deliveredCount > 0,
            desktopCount: deliveredCount,
            eventId: clientEventId,
          });
        } catch {
          sendJson(res, 400, { error: 'طلب غير صالح.' });
        }
        return;
      }

      if (pathname === '/api/sync/ack' && method === 'POST') {
        try {
          const body = await readJsonBody(req);
          const roomId = sanitizeRoomId(body.room);
          const eventIds = Array.isArray(body.eventIds) ? body.eventIds : [];
          const room = syncRooms.get(roomId);
          if (room && eventIds.length > 0) {
            const ackSet = new Set(eventIds.filter((id) => typeof id === 'string'));
            room.pendingProducts = room.pendingProducts.filter((p) => !ackSet.has(p.clientEventId));
          }
          sendJson(res, 200, { ok: true });
        } catch {
          sendJson(res, 200, { ok: true });
        }
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'المسار غير موجود' });
        return;
      }

      // Serve static built SPA from dist/
      const safeRel = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(distDir, safeRel === '/' ? 'index.html' : safeRel);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });

    server.on('error', (err) => {
      if (err && err.code === 'EADDRINUSE' && activePort === 3000) {
        activePort = 0;
        server.listen(0, '0.0.0.0');
      } else {
        reject(err);
      }
    });

    server.listen(activePort, '0.0.0.0', () => {
      const addr = server.address();
      activePort = typeof addr === 'object' && addr ? addr.port : activePort;
      resolve({ server, port: activePort });
    });
  });
}

let mainWindow = null;
let localServer = null;

async function createWindow() {
  const distDir = path.join(__dirname, '..', 'dist');
  const iconPath = path.join(__dirname, '..', 'public', 'pwa-512x512.png');

  const started = await startLocalServer(distDir);
  localServer = started.server;

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 680,
    title: 'رصيد POS — نظام الكاشير والمخزون',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    backgroundColor: '#F6F7F9',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.maximize();
  await mainWindow.loadURL(`http://127.0.0.1:${started.port}/`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  void createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('window-all-closed', () => {
  if (localServer) {
    try {
      localServer.close();
    } catch {
      // Ignore
    }
    localServer = null;
  }
  if (process.platform !== 'darwin') app.quit();
});
