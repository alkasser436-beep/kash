import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type Currency,
  type Customer,
  type DebtTransaction,
  type PendingScan,
  type Product,
  type SaleRecord,
} from '../types';
import { getInitialLanguage } from '../i18n/translations';

const DB_NAME = 'raseed_pos_db';
const DB_VERSION = 2;

const STORE_PRODUCTS = 'products';
const STORE_SALES = 'sales';
const STORE_SETTINGS = 'settings';
const STORE_PENDING_SCANS = 'pendingScans';
const STORE_CUSTOMERS = 'customers';
const STORE_DEBT_TXS = 'debtTransactions';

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
      if (!db.objectStoreNames.contains(STORE_CUSTOMERS)) {
        const custStore = db.createObjectStore(STORE_CUSTOMERS, { keyPath: 'id' });
        custStore.createIndex('name', 'name', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_DEBT_TXS)) {
        const txStore = db.createObjectStore(STORE_DEBT_TXS, { keyPath: 'id' });
        txStore.createIndex('customerId', 'customerId', { unique: false });
        txStore.createIndex('createdAt', 'createdAt', { unique: false });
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
  customers: Customer[];
  debtTransactions: DebtTransaction[];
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
    [STORE_PRODUCTS, STORE_SALES, STORE_PENDING_SCANS, STORE_CUSTOMERS, STORE_DEBT_TXS],
    'readonly'
  );
  const [products, sales, pendingScans, customers, debtTransactions] = await Promise.all([
    reqPromise<Product[]>(readTx.objectStore(STORE_PRODUCTS).getAll()),
    reqPromise<SaleRecord[]>(readTx.objectStore(STORE_SALES).getAll()),
    reqPromise<PendingScan[]>(readTx.objectStore(STORE_PENDING_SCANS).getAll()),
    reqPromise<Customer[]>(readTx.objectStore(STORE_CUSTOMERS).getAll()),
    reqPromise<DebtTransaction[]>(readTx.objectStore(STORE_DEBT_TXS).getAll()),
  ]);

  products.sort((a, b) => b.updatedAt - a.updatedAt);
  sales.sort((a, b) => b.createdAt - a.createdAt);
  pendingScans.sort((a, b) => b.createdAt - a.createdAt);
  customers.sort((a, b) => b.updatedAt - a.updatedAt);
  debtTransactions.sort((a, b) => b.createdAt - a.createdAt);

  return { products, sales, customers, debtTransactions, settings, pendingScans };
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

function normalizeBalance(val: number): number {
  const rounded = Math.round(val * 1000) / 1000;
  return Math.abs(rounded) < 0.005 ? 0 : Math.max(0, rounded);
}

export async function saveCustomer(customer: Customer): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_CUSTOMERS, 'readwrite');
  tx.objectStore(STORE_CUSTOMERS).put(customer);
  await txDone(tx);
}

export async function deleteCustomerAndTransactions(customerId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([STORE_CUSTOMERS, STORE_DEBT_TXS], 'readwrite');
  tx.objectStore(STORE_CUSTOMERS).delete(customerId);
  const txStore = tx.objectStore(STORE_DEBT_TXS);
  const allTxs = await reqPromise<DebtTransaction[]>(txStore.getAll());
  for (const item of allTxs) {
    if (item.customerId === customerId) {
      txStore.delete(item.id);
    }
  }
  await txDone(tx);
}

export async function recordDebtSaleAtomic(
  sale: SaleRecord,
  stockDeductions: Array<{ productId: string; quantity: number }>,
  customerInput: Customer,
  debtAmount: {
    amountUsd: number;
    amountLbp: number;
    inputAmount: number;
    inputCurrency: Currency;
    exchangeRate: number;
    note?: string;
  }
): Promise<{
  updatedProducts: Product[];
  updatedCustomer: Customer;
  transaction: DebtTransaction;
}> {
  const db = await openDatabase();
  const tx = db.transaction(
    [STORE_SALES, STORE_PRODUCTS, STORE_CUSTOMERS, STORE_DEBT_TXS],
    'readwrite'
  );
  const pStore = tx.objectStore(STORE_PRODUCTS);
  const sStore = tx.objectStore(STORE_SALES);
  const cStore = tx.objectStore(STORE_CUSTOMERS);
  const dStore = tx.objectStore(STORE_DEBT_TXS);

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

  const now = Date.now();
  const existingCustomer = await reqPromise<Customer | undefined>(cStore.get(customerInput.id));
  const baseBalance = existingCustomer ? existingCustomer.balanceUsd : 0;
  const nextBalance = normalizeBalance(baseBalance + debtAmount.amountUsd);

  const updatedCustomer: Customer = {
    ...(existingCustomer || customerInput),
    name: customerInput.name.trim(),
    phone: customerInput.phone?.trim() || existingCustomer?.phone || undefined,
    balanceUsd: nextBalance,
    createdAt: existingCustomer?.createdAt || customerInput.createdAt || now,
    updatedAt: now,
  };
  cStore.put(updatedCustomer);

  const transaction: DebtTransaction = {
    id: `dtx_${now}_${Math.random().toString(36).slice(2, 7)}`,
    customerId: updatedCustomer.id,
    type: 'debt',
    amountUsd: debtAmount.amountUsd,
    amountLbp: debtAmount.amountLbp,
    inputAmount: debtAmount.inputAmount,
    inputCurrency: debtAmount.inputCurrency,
    exchangeRate: debtAmount.exchangeRate,
    balanceAfterUsd: nextBalance,
    saleId: sale.id,
    invoiceNumber: sale.invoiceNumber,
    note: debtAmount.note,
    createdAt: now,
  };
  dStore.put(transaction);

  await txDone(tx);
  return { updatedProducts, updatedCustomer, transaction };
}

export async function recordDebtEntryAtomic(
  customerId: string,
  type: 'payment' | 'debt',
  entry: {
    amountUsd: number;
    amountLbp: number;
    inputAmount: number;
    inputCurrency: Currency;
    exchangeRate: number;
    note?: string;
  }
): Promise<{ updatedCustomer: Customer; transaction: DebtTransaction }> {
  const db = await openDatabase();
  const tx = db.transaction([STORE_CUSTOMERS, STORE_DEBT_TXS], 'readwrite');
  const cStore = tx.objectStore(STORE_CUSTOMERS);
  const dStore = tx.objectStore(STORE_DEBT_TXS);

  const existing = await reqPromise<Customer | undefined>(cStore.get(customerId));
  if (!existing) {
    throw new Error('Customer not found');
  }

  const now = Date.now();
  const delta = type === 'payment' ? -entry.amountUsd : entry.amountUsd;
  const nextBalance = normalizeBalance(existing.balanceUsd + delta);

  const updatedCustomer: Customer = {
    ...existing,
    balanceUsd: nextBalance,
    updatedAt: now,
  };
  cStore.put(updatedCustomer);

  const transaction: DebtTransaction = {
    id: `dtx_${now}_${Math.random().toString(36).slice(2, 7)}`,
    customerId: existing.id,
    type,
    amountUsd: entry.amountUsd,
    amountLbp: entry.amountLbp,
    inputAmount: entry.inputAmount,
    inputCurrency: entry.inputCurrency,
    exchangeRate: entry.exchangeRate,
    balanceAfterUsd: nextBalance,
    note: entry.note?.trim() || undefined,
    createdAt: now,
  };
  dStore.put(transaction);

  await txDone(tx);
  return { updatedCustomer, transaction };
}

export async function replaceAllData(data: {
  products: Product[];
  sales: SaleRecord[];
  customers?: Customer[];
  debtTransactions?: DebtTransaction[];
  settings?: AppSettings;
  pendingScans?: PendingScan[];
}): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(
    [STORE_PRODUCTS, STORE_SALES, STORE_SETTINGS, STORE_PENDING_SCANS, STORE_CUSTOMERS, STORE_DEBT_TXS],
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

  if (data.customers) {
    const cStore = tx.objectStore(STORE_CUSTOMERS);
    cStore.clear();
    for (const c of data.customers) cStore.put(c);
  }

  if (data.debtTransactions) {
    const dStore = tx.objectStore(STORE_DEBT_TXS);
    dStore.clear();
    for (const d of data.debtTransactions) dStore.put(d);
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
    [STORE_PRODUCTS, STORE_SALES, STORE_PENDING_SCANS, STORE_SETTINGS, STORE_CUSTOMERS, STORE_DEBT_TXS],
    'readwrite'
  );
  tx.objectStore(STORE_PRODUCTS).clear();
  tx.objectStore(STORE_SALES).clear();
  tx.objectStore(STORE_PENDING_SCANS).clear();
  tx.objectStore(STORE_CUSTOMERS).clear();
  tx.objectStore(STORE_DEBT_TXS).clear();
  tx.objectStore(STORE_SETTINGS).put({ key: '__initialized__', value: true });
  tx.objectStore(STORE_SETTINGS).put({ key: 'app_settings', value: DEFAULT_SETTINGS });
  await txDone(tx);
}
