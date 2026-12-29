import { DEFAULT_SETTINGS, type AppSettings, type PendingScan, type Product, type SaleRecord } from '../types';
import { getInitialLanguage } from '../i18n/translations';

const DB_NAME = 'raseed_pos_db';
const DB_VERSION = 1;

const STORE_PRODUCTS = 'products';
const STORE_SALES = 'sales';
const STORE_SETTINGS = 'settings';
const STORE_PENDING_SCANS = 'pendingScans';

// IDs of previously bundled sample items to remove cleanly for existing installations
const LEGACY_SEED_IDS = [
  'p_01', 'p_02', 'p_03', 'p_04', 'p_05', 'p_06',
  'p_07', 'p_08', 'p_09', 'p_10', 'p_11', 'p_12',
  'p_13', 'p_14', 'p_15', 'p_16', 'p_17', 'p_18',
];

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
        const productStore = db.createObjectStore(STORE_PRODUCTS, { keyPath: 'id' });
        productStore.createIndex('barcode', 'barcode', { unique: false });
        productStore.createIndex('category', 'category', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SALES)) {
        const salesStore = db.createObjectStore(STORE_SALES, { keyPath: 'id' });
        salesStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_PENDING_SCANS)) {
        db.createObjectStore(STORE_PENDING_SCANS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function initializeDbAndLoad(): Promise<{
  products: Product[];
  sales: SaleRecord[];
  settings: AppSettings;
  pendingScans: PendingScan[];
}> {
  const db = await openDatabase();

  const settingsTx = db.transaction(STORE_SETTINGS, 'readonly');
  const [initializedEntry, seedRemovedEntry, savedSettingsEntry] = await Promise.all([
    reqPromise<{ key: string; value: unknown } | undefined>(
      settingsTx.objectStore(STORE_SETTINGS).get('__initialized__')
    ),
    reqPromise<{ key: string; value: unknown } | undefined>(
      settingsTx.objectStore(STORE_SETTINGS).get('__seed_removed_v1__')
    ),
    reqPromise<{ key: string; value: Partial<AppSettings> } | undefined>(
      settingsTx.objectStore(STORE_SETTINGS).get('app_settings')
    ),
  ]);

  const settings: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...(savedSettingsEntry?.value || {}),
    language: savedSettingsEntry?.value?.language || getInitialLanguage(),
    labelSettings: {
      ...DEFAULT_SETTINGS.labelSettings,
      ...(savedSettingsEntry?.value?.labelSettings || {}),
    },
  };

  if (!initializedEntry || !seedRemovedEntry) {
    const migrateTx = db.transaction([STORE_PRODUCTS, STORE_SETTINGS], 'readwrite');
    const pStore = migrateTx.objectStore(STORE_PRODUCTS);
    for (const id of LEGACY_SEED_IDS) {
      pStore.delete(id);
    }
    const sStore = migrateTx.objectStore(STORE_SETTINGS);
    sStore.put({ key: '__initialized__', value: true });
    sStore.put({ key: '__seed_removed_v1__', value: true });
    if (!initializedEntry) {
      sStore.put({ key: 'app_settings', value: settings });
    }
    await txDone(migrateTx);
  }

  const readTx = db.transaction(
    [STORE_PRODUCTS, STORE_SALES, STORE_PENDING_SCANS],
    'readonly'
  );
  const [products, sales, pendingScans] = await Promise.all([
    reqPromise<Product[]>(readTx.objectStore(STORE_PRODUCTS).getAll()),
    reqPromise<SaleRecord[]>(readTx.objectStore(STORE_SALES).getAll()),
    reqPromise<PendingScan[]>(readTx.objectStore(STORE_PENDING_SCANS).getAll()),
  ]);

  products.sort((a, b) => b.updatedAt - a.updatedAt);
  sales.sort((a, b) => b.createdAt - a.createdAt);
  pendingScans.sort((a, b) => b.createdAt - a.createdAt);

  return { products, sales, settings, pendingScans };
}

export async function saveProduct(product: Product): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
  tx.objectStore(STORE_PRODUCTS).put(product);
  await txDone(tx);
}

export async function deleteProductById(id: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
  tx.objectStore(STORE_PRODUCTS).delete(id);
  await txDone(tx);
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_SETTINGS, 'readwrite');
  tx.objectStore(STORE_SETTINGS).put({ key: 'app_settings', value: settings });
  await txDone(tx);
}

export async function recordSaleAtomic(
  sale: SaleRecord,
  stockDeductions: Array<{ productId: string; quantity: number }>
): Promise<Product[]> {
  const db = await openDatabase();
  const tx = db.transaction([STORE_SALES, STORE_PRODUCTS], 'readwrite');
  const pStore = tx.objectStore(STORE_PRODUCTS);
  const sStore = tx.objectStore(STORE_SALES);

  sStore.put(sale);

  const updatedProducts: Product[] = [];
  for (const item of stockDeductions) {
    const existing = await reqPromise<Product | undefined>(pStore.get(item.productId));
    if (existing) {
      const next: Product = {
        ...existing,
        stock: Math.max(0, Math.round((existing.stock - item.quantity) * 1000) / 1000),
        updatedAt: Date.now(),
      };
      pStore.put(next);
      updatedProducts.push(next);
    }
  }

  await txDone(tx);
  return updatedProducts;
}

export async function savePendingScan(scan: PendingScan): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_PENDING_SCANS, 'readwrite');
  tx.objectStore(STORE_PENDING_SCANS).put(scan);
  await txDone(tx);
}

export async function deletePendingScan(id: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_PENDING_SCANS, 'readwrite');
  tx.objectStore(STORE_PENDING_SCANS).delete(id);
  await txDone(tx);
}

export async function replaceAllData(data: {
  products: Product[];
  sales: SaleRecord[];
  settings?: AppSettings;
  pendingScans?: PendingScan[];
}): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(
    [STORE_PRODUCTS, STORE_SALES, STORE_SETTINGS, STORE_PENDING_SCANS],
    'readwrite'
  );

  const pStore = tx.objectStore(STORE_PRODUCTS);
  pStore.clear();
  for (const p of data.products) pStore.put(p);

  const sStore = tx.objectStore(STORE_SALES);
  sStore.clear();
  for (const s of data.sales) sStore.put(s);

  const setStore = tx.objectStore(STORE_SETTINGS);
  setStore.put({ key: '__initialized__', value: true });
  if (data.settings) {
    setStore.put({ key: 'app_settings', value: data.settings });
  }

  if (data.pendingScans) {
    const psStore = tx.objectStore(STORE_PENDING_SCANS);
    psStore.clear();
    for (const ps of data.pendingScans) psStore.put(ps);
  }

  await txDone(tx);
}

export async function mergeImportedProducts(products: Product[]): Promise<Product[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
  const pStore = tx.objectStore(STORE_PRODUCTS);
  const existingAll = await reqPromise<Product[]>(pStore.getAll());
  const byBarcode = new Map<string, Product>();
  for (const ex of existingAll) {
    if (ex.barcode) byBarcode.set(ex.barcode, ex);
  }

  for (const incoming of products) {
    const match = incoming.barcode ? byBarcode.get(incoming.barcode) : undefined;
    if (match) {
      pStore.put({
        ...incoming,
        id: match.id,
        createdAt: match.createdAt,
        updatedAt: Date.now(),
      });
    } else {
      pStore.put(incoming);
    }
  }

  const finalAll = await reqPromise<Product[]>(pStore.getAll());
  await txDone(tx);
  finalAll.sort((a, b) => b.updatedAt - a.updatedAt);
  return finalAll;
}

export async function clearAllDataAndReset(): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(
    [STORE_PRODUCTS, STORE_SALES, STORE_PENDING_SCANS, STORE_SETTINGS],
    'readwrite'
  );
  tx.objectStore(STORE_PRODUCTS).clear();
  tx.objectStore(STORE_SALES).clear();
  tx.objectStore(STORE_PENDING_SCANS).clear();
  tx.objectStore(STORE_SETTINGS).put({ key: '__initialized__', value: true });
  tx.objectStore(STORE_SETTINGS).put({ key: 'app_settings', value: DEFAULT_SETTINGS });
  await txDone(tx);
}
