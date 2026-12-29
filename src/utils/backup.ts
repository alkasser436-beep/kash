import * as XLSX from 'xlsx';
import type {
  AppSettings,
  BackupPayload,
  Currency,
  Customer,
  DebtTransaction,
  PendingScan,
  Product,
  SaleRecord,
} from '../types';
import { getDualPrices } from './currency';

export function exportJsonBackup(
  products: Product[],
  sales: SaleRecord[],
  settings: AppSettings,
  pendingScans: PendingScan[],
  customers: Customer[] = [],
  debtTransactions: DebtTransaction[] = []
) {
  const payload: BackupPayload = {
    app: 'raseed-pos',
    version: 2,
    exportedAt: Date.now(),
    settings,
    products,
    sales,
    customers,
    debtTransactions,
    pendingScans,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const dateStr = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `raseed-pos-backup-${dateStr}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function parseJsonBackup(file: File): Promise<BackupPayload> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<BackupPayload>;
  if (!parsed || !Array.isArray(parsed.products) || !Array.isArray(parsed.sales)) {
    throw new Error('ملف النسخة الاحتياطية غير صالح أو لا يحتوي على بيانات المنتجات والمبيعات.');
  }
  return {
    app: 'raseed-pos',
    version: parsed.version || 1,
    exportedAt: parsed.exportedAt || Date.now(),
    settings: parsed.settings as AppSettings,
    products: parsed.products,
    sales: parsed.sales,
    customers: Array.isArray(parsed.customers) ? parsed.customers : [],
    debtTransactions: Array.isArray(parsed.debtTransactions) ? parsed.debtTransactions : [],
    pendingScans: Array.isArray(parsed.pendingScans) ? parsed.pendingScans : [],
  };
}

export function exportExcelBackup(
  products: Product[],
  sales: SaleRecord[],
  settings: AppSettings,
  customers: Customer[] = []
) {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Inventory / Products
  const productRows = products.map((p) => {
    const saleDual = getDualPrices(p.salePrice, p.saleCurrency, settings.exchangeRate, settings.lbpRounding);
    const costDual = getDualPrices(p.costPrice, p.costCurrency, settings.exchangeRate, settings.lbpRounding);
    return {
      'الباركود': p.barcode,
      'اسم المنتج': p.name,
      'النكهة': p.flavor || '',
      'الحجم': p.size || '',
      'التصنيف': p.category,
      'الكمية': p.stock,
      'سعر التكلفة': p.costPrice,
      'عملة التكلفة': p.costCurrency,
      'سعر التكلفة ($)': Number(costDual.usd.toFixed(2)),
      'سعر البيع': p.salePrice,
      'عملة البيع': p.saleCurrency,
      'سعر البيع ($)': Number(saleDual.usd.toFixed(2)),
      'سعر البيع (ل.ل)': Math.round(saleDual.lbp),
    };
  });
  const wsProducts = XLSX.utils.json_to_sheet(productRows);
  XLSX.utils.book_append_sheet(wb, wsProducts, 'المخزون');

  // Sheet 2: Sales Invoices
  const salesRows = sales.map((s) => ({
    'رقم الفاتورة': s.invoiceNumber,
    'التاريخ': new Date(s.createdAt).toLocaleString('en-GB'),
    'طريقة الدفع': s.paymentMethod === 'debt' ? 'دين' : 'نقدي',
    'الزبون': s.customerName || '',
    'عدد القطع': s.itemCount,
    'سعر الصرف': s.exchangeRate,
    'الإجمالي ($)': Number(s.totalUsd.toFixed(2)),
    'الإجمالي (ل.ل)': Math.round(s.totalLbp),
    'صافي الربح ($)': Number(s.profitUsd.toFixed(2)),
    'المدفوع ($)': Number(s.paidUsd.toFixed(2)),
    'المدفوع (ل.ل)': Math.round(s.paidLbp),
    'عملة الباقي': s.changeCurrency,
    'الباقي ($)': Number(s.changeUsd.toFixed(2)),
    'الباقي (ل.ل)': Math.round(s.changeLbp),
  }));
  const wsSales = XLSX.utils.json_to_sheet(salesRows);
  XLSX.utils.book_append_sheet(wb, wsSales, 'الفواتير');

  // Sheet 3: Customer Debts
  if (customers.length > 0) {
    const debtRows = customers.map((c) => ({
      'اسم الزبون': c.name,
      'الهاتف': c.phone || '',
      'الرصيد المتبقي ($)': Number(c.balanceUsd.toFixed(2)),
      'الرصيد المتبقي (ل.ل)': Math.round(c.balanceUsd * settings.exchangeRate),
      'ملاحظات': c.notes || '',
    }));
    const wsDebts = XLSX.utils.json_to_sheet(debtRows);
    XLSX.utils.book_append_sheet(wb, wsDebts, 'الديون');
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `raseed-pos-report-${dateStr}.xlsx`);
}

export async function parseExcelProducts(file: File): Promise<Product[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames.find((n) => n === 'المخزون') || wb.SheetNames[0];
  if (!sheetName) {
    throw new Error('ملف Excel فارغ لا يحتوي على أوراق عمل.');
  }
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
  if (!rows.length) {
    throw new Error('لم يتم العثور على صفوف منتجات في الملف.');
  }

  const now = Date.now();
  return rows
    .map((row, idx): Product | null => {
      const name = String(row['اسم المنتج'] ?? row['name'] ?? '').trim();
      if (!name) return null;

      const barcode = String(row['الباركود'] ?? row['barcode'] ?? '').trim();
      const flavor = String(row['النكهة'] ?? row['flavor'] ?? '').trim();
      const size = String(row['الحجم'] ?? row['size'] ?? '').trim();
      const category = String(row['التصنيف'] ?? row['category'] ?? 'أخرى').trim() || 'أخرى';
      const stock = Math.max(0, Number(row['الكمية'] ?? row['stock'] ?? 0) || 0);
      const costPrice = Math.max(0, Number(row['سعر التكلفة'] ?? row['costPrice'] ?? 0) || 0);
      const rawCostCurr = String(row['عملة التكلفة'] ?? row['costCurrency'] ?? 'USD').toUpperCase();
      const costCurrency: Currency = rawCostCurr === 'LBP' ? 'LBP' : 'USD';
      const salePrice = Math.max(0, Number(row['سعر البيع'] ?? row['salePrice'] ?? 0) || 0);
      const rawSaleCurr = String(row['عملة البيع'] ?? row['saleCurrency'] ?? 'USD').toUpperCase();
      const saleCurrency: Currency = rawSaleCurr === 'LBP' ? 'LBP' : 'USD';

      return {
        id: `imp_${now}_${idx}`,
        barcode: barcode || `AUTO${now}${idx}`,
        name,
        flavor,
        size,
        category,
        stock,
        costPrice,
        costCurrency,
        salePrice,
        saleCurrency,
        createdAt: now,
        updatedAt: now,
      };
    })
    .filter((p): p is Product => p !== null);
}
