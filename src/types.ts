export type Language = 'ar' | 'en';
export type Currency = 'USD' | 'LBP';
export type PaperSize = '80mm' | '58mm' | 'A4' | 'A5';
export type ThemeMode = 'light' | 'dark';
export type AppView = 'home' | 'pos' | 'debts' | 'inventory' | 'scale' | 'labels' | 'reports' | 'settings';
export type PaymentMethod = 'cash' | 'debt';
export type DebtTransactionType = 'debt' | 'payment';
export type UnitType = 'piece' | 'weight';
export type BarcodeFormat = 'EAN13' | 'CODE128';
export type LabelAlign = 'center' | 'right' | 'left';
export type LabelPrintMode = 'thermal' | 'a4-grid';
export type BarcodeStatus = 'verified' | 'pending_barcode' | 'generated';

export interface PriceHistoryEntry {
  at: number;
  exchangeRate: number;
  oldCostPrice: number;
  oldCostCurrency: Currency;
  newCostPrice: number;
  newCostCurrency: Currency;
  oldSalePrice: number;
  oldSaleCurrency: Currency;
  newSalePrice: number;
  newSaleCurrency: Currency;
  addedStock?: number;
  source: 'mobile' | 'desktop';
}

export interface LabelSettings {
  widthCm: number;
  heightCm: number;
  marginMm: number;
  align: LabelAlign;
  printMode: LabelPrintMode;
  barcodeFormat: BarcodeFormat;
  barcodeHeightPx: number;
  fontSizePt: number;
  showName: boolean;
  showFlavor: boolean;
  showPriceUsd: boolean;
  showPriceLbp: boolean;
  showBarcodeNumber: boolean;
  showStoreName: boolean;
  showBorderPreview: boolean;
}

export const DEFAULT_LABEL_SETTINGS: LabelSettings = {
  widthCm: 5,
  heightCm: 3,
  marginMm: 2,
  align: 'center',
  printMode: 'thermal',
  barcodeFormat: 'EAN13',
  barcodeHeightPx: 42,
  fontSizePt: 9,
  showName: true,
  showFlavor: true,
  showPriceUsd: true,
  showPriceLbp: true,
  showBarcodeNumber: true,
  showStoreName: false,
  showBorderPreview: true,
};

export const PRODUCT_CATEGORIES = [
  'مشروبات وعصائر',
  'سناكس وشيبس',
  'ألبان وأجبان',
  'مواد غذائية',
  'معلبات',
  'حلويات وبسكويت',
  'منظفات وعناية',
  'مخبوزات',
  'مجمدات',
  'أخرى',
] as const;

export type ProductCategory = string;

export interface Product {
  id: string;
  barcode: string;
  barcodeStatus?: BarcodeStatus;
  name: string;
  flavor: string;
  size: string;
  details?: string;
  category: ProductCategory;
  stock: number;
  costPrice: number;
  costCurrency: Currency;
  salePrice: number;
  saleCurrency: Currency;
  priceHistory?: PriceHistoryEntry[];
  unitType?: UnitType;
  pluCode?: string;
  createdAt: number;
  updatedAt: number;
}

export interface CatalogProductSummary {
  id: string;
  barcode: string;
  name: string;
  flavor: string;
  size: string;
  category: string;
  stock: number;
  costPrice: number;
  costCurrency: Currency;
  salePrice: number;
  saleCurrency: Currency;
  unitType?: UnitType;
  pluCode?: string;
}

export interface CartItem {
  productId: string;
  barcode: string;
  name: string;
  flavor: string;
  size: string;
  quantity: number;
  maxStock: number;
  unitPrice: number;
  unitCurrency: Currency;
  unitCost: number;
  costCurrency: Currency;
  unitType?: UnitType;
  isWeightItem?: boolean;
  weightGrams?: number;
}

export interface SaleItem {
  productId: string;
  barcode: string;
  name: string;
  flavor: string;
  size: string;
  quantity: number;
  unitPriceUsd: number;
  unitPriceLbp: number;
  lineTotalUsd: number;
  lineTotalLbp: number;
  lineProfitUsd: number;
  unitType?: UnitType;
  isWeightItem?: boolean;
  weightGrams?: number;
}

export interface SaleRecord {
  id: string;
  invoiceNumber: string;
  items: SaleItem[];
  itemCount: number;
  totalUsd: number;
  totalLbp: number;
  profitUsd: number;
  exchangeRate: number;
  paidUsd: number;
  paidLbp: number;
  totalPaidUsd: number;
  changeCurrency: Currency;
  changeUsd: number;
  changeLbp: number;
  paymentMethod?: PaymentMethod;
  customerId?: string;
  customerName?: string;
  createdAt: number;
}

export interface Customer {
  id: string;
  name: string;
  phone?: string;
  notes?: string;
  balanceUsd: number;
  createdAt: number;
  updatedAt: number;
}

export interface DebtTransaction {
  id: string;
  customerId: string;
  type: DebtTransactionType;
  amountUsd: number;
  amountLbp: number;
  inputAmount: number;
  inputCurrency: Currency;
  exchangeRate: number;
  balanceAfterUsd: number;
  saleId?: string;
  invoiceNumber?: string;
  note?: string;
  createdAt: number;
}

export interface AppSettings {
  language: Language;
  exchangeRate: number;
  storeName: string;
  storePhone: string;
  storeAddress: string;
  receiptFooter: string;
  paperSize: PaperSize;
  soundEnabled: boolean;
  theme: ThemeMode;
  autoPrintOnSale: boolean;
  lbpRounding: number;
  lowStockThreshold: number;
  labelSettings: LabelSettings;
}

export interface PendingScan {
  id: string;
  imageBase64: string;
  mimeType: string;
  createdAt: number;
  note?: string;
}

export interface VisionProductResult {
  name: string;
  flavor: string;
  size: string;
  barcode: string;
  category: string;
  details?: string;
  notes?: string;
}

export interface SyncProductPayload {
  clientEventId: string;
  barcode: string;
  barcodeStatus?: BarcodeStatus;
  name: string;
  flavor: string;
  size: string;
  details?: string;
  category: string;
  stock: number;
  costPrice: number;
  costCurrency: Currency;
  salePrice: number;
  saleCurrency: Currency;
  matchedProductId?: string;
  keepPricing?: boolean;
  receivedAt: number;
}

export interface SyncPresence {
  desktopCount: number;
  mobileCount: number;
}

export interface BackupPayload {
  app: 'raseed-pos';
  version: number;
  exportedAt: number;
  settings: AppSettings;
  products: Product[];
  sales: SaleRecord[];
  customers?: Customer[];
  debtTransactions?: DebtTransaction[];
  pendingScans?: PendingScan[];
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'ar',
  exchangeRate: 89500,
  storeName: 'سوبر ماركت الرصيد',
  storePhone: '70 123 456',
  storeAddress: 'بيروت - الشارع الرئيسي',
  receiptFooter: 'شكراً لتسوقكم معنا — البضاعة المباعة ترد خلال 24 ساعة بالفاتورة',
  paperSize: '80mm',
  soundEnabled: true,
  theme: 'light',
  autoPrintOnSale: false,
  lbpRounding: 1000,
  lowStockThreshold: 5,
  labelSettings: DEFAULT_LABEL_SETTINGS,
};
