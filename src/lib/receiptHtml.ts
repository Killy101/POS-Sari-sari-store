import type {
  CustomerLedgerEntry,
  CustomerWithStats,
  StoreSettings,
  TransactionDetail,
} from '@/types/models';
import { formatCurrency, formatDateTime, getPaymentMethodLabel } from '@/lib/utils';

export type ThermalReceiptWidth = '58mm' | '80mm';

function escapeHtml(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Builds a standalone monochrome HTML document sized strictly for 58mm or 80mm thermal printers.
export function buildThermalReceiptHtml(params: {
  transaction: TransactionDetail;
  settings: StoreSettings;
  width: ThermalReceiptWidth;
  isReprint?: boolean;
}): string {
  const { transaction, settings, width, isReprint = false } = params;
  const symbol = settings.general.currencySymbol;
  const is58 = width === '58mm';
  const contentWidthMm = is58 ? 48 : 72;
  const baseFontPx = is58 ? 11 : 12;
  const smallFontPx = is58 ? 10 : 11;
  const titleFontPx = is58 ? 13 : 15;

  const itemsHtml = transaction.items
    .map((item) => {
      const badges = [
        item.isQuickSale ? '[QS]' : '',
        !item.isQuickSale && item.saleUnit === 'pack'
          ? `[${item.priceTier === 'wholesale' ? 'Wholesale Pack' : 'Pack'}]`
          : '',
      ]
        .filter(Boolean)
        .join(' ');
      const unitDetail =
        item.saleUnit === 'pack'
          ? `${item.quantity} ${item.quantity === 1 ? 'pack' : 'packs'} (${item.basePiecesQuantity} pcs)`
          : `${item.quantity} ${item.quantity === 1 ? 'pc' : 'pcs'}`;

      return `
        <div class="item">
          <div class="row bold">
            <span class="item-name">${escapeHtml(item.productNameSnapshot)}${badges ? ` ${escapeHtml(badges)}` : ''}</span>
            <span class="nowrap">${escapeHtml(formatCurrency(item.lineTotal, symbol))}</span>
          </div>
          <div class="small">${escapeHtml(unitDetail)} x ${escapeHtml(formatCurrency(item.unitPriceSnapshot, symbol))}</div>
        </div>
      `;
    })
    .join('');

  const splitPaymentsHtml =
    transaction.payments && transaction.payments.length > 1
      ? `<div class="split-box">
          ${transaction.payments
            .map(
              (leg) =>
                `<div class="row small">
                  <span>${escapeHtml(getPaymentMethodLabel(leg.method))}</span>
                  <span class="bold nowrap">${escapeHtml(formatCurrency(leg.amountDue, symbol))}</span>
                </div>`
            )
            .join('')}
        </div>`
      : '';

  const utangRowsHtml =
    transaction.utangAmount > 0
      ? `
        <div class="row small">
          <span>Paid Now</span>
          <span class="nowrap">${escapeHtml(formatCurrency(transaction.cashPaidAmount, symbol))}</span>
        </div>
        <div class="row small bold">
          <span>Utang Charged</span>
          <span class="nowrap">${escapeHtml(formatCurrency(transaction.utangAmount, symbol))}</span>
        </div>
      `
      : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(transaction.receiptNumber)}</title>
  <style>
    @page {
      size: ${is58 ? '58mm' : '80mm'} auto;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    html, body {
      width: ${contentWidthMm}mm;
      background: #ffffff;
      color: #000000;
      font-family: Consolas, "Courier New", monospace;
      font-size: ${baseFontPx}px;
      line-height: 1.35;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .receipt {
      width: ${contentWidthMm}mm;
      padding: 2mm 1mm 6mm 1mm;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .small { font-size: ${smallFontPx}px; }
    .title {
      font-size: ${titleFontPx}px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }
    .badge {
      display: inline-block;
      margin-top: 3px;
      padding: 1px 5px;
      border: 1px solid #000;
      font-size: ${smallFontPx}px;
      font-weight: 700;
      text-transform: uppercase;
    }
    .divider {
      border-top: 1px dashed #000;
      margin: 5px 0;
    }
    .solid-top {
      border-top: 1px solid #000;
      margin-top: 4px;
      padding-top: 4px;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 6px;
    }
    .item { margin-bottom: 4px; }
    .item-name { word-break: break-word; flex: 1; }
    .nowrap { white-space: nowrap; flex-shrink: 0; }
    .total-row { font-size: ${titleFontPx}px; font-weight: 700; }
    .split-box {
      border-top: 1px dashed #000;
      border-bottom: 1px dashed #000;
      margin: 3px 0;
      padding: 3px 0;
    }
    .footer {
      margin-top: 6px;
      text-align: center;
      font-size: ${smallFontPx}px;
    }
  </style>
</head>
<body>
  <div class="receipt">
    <div class="center">
      <div class="title">${escapeHtml(settings.general.storeName)}</div>
      ${settings.receipt.headerMessage ? `<div class="small">${escapeHtml(settings.receipt.headerMessage)}</div>` : ''}
      ${settings.general.storeAddress ? `<div class="small">${escapeHtml(settings.general.storeAddress)}</div>` : ''}
      ${settings.general.storePhone ? `<div class="small">Tel: ${escapeHtml(settings.general.storePhone)}</div>` : ''}
      ${isReprint ? '<div class="badge">REPRINT COPY</div>' : ''}
      ${transaction.status !== 'completed' ? `<div class="badge">STATUS: ${escapeHtml(transaction.status)}</div>` : ''}
    </div>

    <div class="divider"></div>

    <div class="row small">
      <span>Receipt:</span>
      <span class="bold nowrap">${escapeHtml(transaction.receiptNumber)}</span>
    </div>
    <div class="row small">
      <span>Date:</span>
      <span class="nowrap">${escapeHtml(formatDateTime(transaction.createdAt))}</span>
    </div>
    ${
      settings.receipt.showCashierName
        ? `<div class="row small"><span>Cashier:</span><span class="nowrap">${escapeHtml(transaction.cashierName)}</span></div>`
        : ''
    }
    ${
      settings.receipt.showCustomerInfo && transaction.customerName
        ? `<div class="row small"><span>Customer:</span><span class="nowrap">${escapeHtml(transaction.customerName)}</span></div>`
        : ''
    }

    <div class="divider"></div>

    <div class="row small bold" style="margin-bottom:3px;">
      <span>ITEM</span>
      <span>AMOUNT</span>
    </div>
    ${itemsHtml}

    <div class="divider"></div>

    <div class="row small">
      <span>Subtotal (${transaction.itemCount} item${transaction.itemCount === 1 ? '' : 's'})</span>
      <span class="nowrap">${escapeHtml(formatCurrency(transaction.subtotal, symbol))}</span>
    </div>
    ${
      settings.receipt.showDiscounts && transaction.discountAmount > 0
        ? `<div class="row small"><span>Discount</span><span class="nowrap">-${escapeHtml(formatCurrency(transaction.discountAmount, symbol))}</span></div>`
        : ''
    }
    ${
      settings.receipt.showTaxDetails
        ? `<div class="row small"><span>Tax (${settings.general.taxRatePercent}%)</span><span class="nowrap">${escapeHtml(formatCurrency(transaction.taxAmount, symbol))}</span></div>`
        : ''
    }
    <div class="row total-row solid-top">
      <span>TOTAL</span>
      <span class="nowrap">${escapeHtml(formatCurrency(transaction.totalAmount, symbol))}</span>
    </div>

    <div class="divider"></div>

    <div class="row small">
      <span>Payment</span>
      <span class="bold nowrap">${escapeHtml(getPaymentMethodLabel(transaction.payment.method))}</span>
    </div>
    ${splitPaymentsHtml}
    ${utangRowsHtml}
    ${
      transaction.cashPaidAmount > 0 || transaction.utangAmount === 0
        ? `<div class="row small">
      <span>Tendered</span>
      <span class="nowrap">${escapeHtml(formatCurrency(transaction.payment.amountTendered, symbol))}</span>
    </div>
    <div class="row small bold">
      <span>Change</span>
      <span class="nowrap">${escapeHtml(formatCurrency(transaction.payment.changeAmount, symbol))}</span>
    </div>`
        : ''
    }
    ${
      transaction.payment.referenceNumber
        ? `<div class="row small"><span>Ref</span><span class="nowrap">${escapeHtml(transaction.payment.referenceNumber)}</span></div>`
        : ''
    }

    <div class="divider"></div>

    ${settings.receipt.footerMessage ? `<div class="footer">${escapeHtml(settings.receipt.footerMessage)}</div>` : ''}
  </div>
</body>
</html>`;
}

export interface CustomerLedgerReceiptParams {
  customer: CustomerWithStats;
  ledger: CustomerLedgerEntry[];
  transactions: TransactionDetail[];
  settings: StoreSettings;
  width: ThermalReceiptWidth;
  printedBy: string;
}

// Builds a standalone monochrome thermal HTML statement showing itemized customer utang charges and payments.
export function buildCustomerLedgerReceiptHtml(params: CustomerLedgerReceiptParams): string {
  const { customer, ledger, transactions, settings, width, printedBy } = params;
  const symbol = settings.general.currencySymbol;
  const is58 = width === '58mm';
  const contentWidthMm = is58 ? 48 : 72;
  const baseFontPx = is58 ? 11 : 12;
  const smallFontPx = is58 ? 10 : 11;
  const titleFontPx = is58 ? 13 : 15;

  const txById = new Map<string, TransactionDetail>();
  for (const tx of transactions) {
    txById.set(tx.id, tx);
  }

  const entriesHtml =
    ledger.length === 0
      ? '<div class="small center" style="padding:4px 0;">No utang ledger entries recorded.</div>'
      : ledger
          .map((entry) => {
            const linkedTx = entry.saleId ? txById.get(entry.saleId) : undefined;
            const typeLabel =
              entry.entryType === 'utang_charge'
                ? entry.saleId
                  ? 'UTANG SALE'
                  : 'MANUAL UTANG'
                : entry.entryType === 'utang_payment'
                  ? 'PAYMENT'
                  : 'REVERSAL';
            const signedAmount = `${entry.amount > 0 ? '+' : ''}${formatCurrency(entry.amount, symbol)}`;

            const itemsBlock =
              entry.entryType === 'utang_charge' && linkedTx && linkedTx.items.length > 0
                ? `<div class="sub-items">
                    ${linkedTx.items
                      .map((item) => {
                        const unitLabel = item.saleUnit === 'pack' ? 'pack' : 'pc';
                        return `<div class="row small">
                          <span class="item-name">- ${item.quantity} ${unitLabel} ${escapeHtml(item.productNameSnapshot)}</span>
                          <span class="nowrap">${escapeHtml(formatCurrency(item.lineTotal, symbol))}</span>
                        </div>`;
                      })
                      .join('')}
                    ${
                      entry.cashPaidOnSale > 0
                        ? `<div class="row small">
                            <span>Cash Paid on Sale</span>
                            <span class="nowrap">${escapeHtml(formatCurrency(entry.cashPaidOnSale, symbol))}</span>
                          </div>`
                        : ''
                    }
                  </div>`
                : '';

            const metaDetail =
              entry.entryType === 'utang_payment' && entry.paymentMethod
                ? `<div class="small">Method: ${escapeHtml(getPaymentMethodLabel(entry.paymentMethod))}${
                    entry.referenceNumber ? ` · Ref: ${escapeHtml(entry.referenceNumber)}` : ''
                  }</div>`
                : '';

            const notesBlock =
              entry.notes && !(entry.entryType === 'utang_charge' && linkedTx)
                ? `<div class="small">${escapeHtml(entry.notes)}</div>`
                : '';

            return `
              <div class="entry">
                <div class="row bold small">
                  <span>${escapeHtml(typeLabel)}${entry.receiptNumber ? ` (${escapeHtml(entry.receiptNumber)})` : ''}</span>
                  <span class="nowrap">${escapeHtml(signedAmount)}</span>
                </div>
                <div class="small">${escapeHtml(formatDateTime(entry.createdAt))}</div>
                ${itemsBlock}
                ${metaDetail}
                ${notesBlock}
                <div class="row small">
                  <span>Balance After</span>
                  <span class="bold nowrap">${escapeHtml(formatCurrency(entry.balanceAfter, symbol))}</span>
                </div>
              </div>
            `;
          })
          .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Utang Statement - ${escapeHtml(customer.name)}</title>
  <style>
    @page {
      size: ${is58 ? '58mm' : '80mm'} auto;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    html, body {
      width: ${contentWidthMm}mm;
      background: #ffffff;
      color: #000000;
      font-family: Consolas, "Courier New", monospace;
      font-size: ${baseFontPx}px;
      line-height: 1.35;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .receipt {
      width: ${contentWidthMm}mm;
      padding: 2mm 1mm 6mm 1mm;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .small { font-size: ${smallFontPx}px; }
    .title {
      font-size: ${titleFontPx}px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }
    .badge {
      display: inline-block;
      margin-top: 3px;
      padding: 1px 5px;
      border: 1px solid #000;
      font-size: ${smallFontPx}px;
      font-weight: 700;
      text-transform: uppercase;
    }
    .divider {
      border-top: 1px dashed #000;
      margin: 5px 0;
    }
    .solid-top {
      border-top: 1px solid #000;
      margin-top: 4px;
      padding-top: 4px;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 6px;
    }
    .entry {
      padding: 4px 0;
      border-bottom: 1px dotted #000;
    }
    .entry:last-child {
      border-bottom: none;
    }
    .sub-items {
      margin: 2px 0 2px 4px;
    }
    .item-name { word-break: break-word; flex: 1; }
    .nowrap { white-space: nowrap; flex-shrink: 0; }
    .total-row { font-size: ${titleFontPx}px; font-weight: 700; }
    .footer {
      margin-top: 6px;
      text-align: center;
      font-size: ${smallFontPx}px;
    }
  </style>
</head>
<body>
  <div class="receipt">
    <div class="center">
      <div class="title">${escapeHtml(settings.general.storeName)}</div>
      ${settings.receipt.headerMessage ? `<div class="small">${escapeHtml(settings.receipt.headerMessage)}</div>` : ''}
      ${settings.general.storeAddress ? `<div class="small">${escapeHtml(settings.general.storeAddress)}</div>` : ''}
      ${settings.general.storePhone ? `<div class="small">Tel: ${escapeHtml(settings.general.storePhone)}</div>` : ''}
      <div class="badge">UTANG LEDGER STATEMENT</div>
    </div>

    <div class="divider"></div>

    <div class="row small">
      <span>Customer:</span>
      <span class="bold nowrap">${escapeHtml(customer.name)}</span>
    </div>
    ${
      customer.phone
        ? `<div class="row small"><span>Phone:</span><span class="nowrap">${escapeHtml(customer.phone)}</span></div>`
        : ''
    }
    <div class="row small">
      <span>Printed:</span>
      <span class="nowrap">${escapeHtml(formatDateTime(new Date().toISOString()))}</span>
    </div>
    <div class="row small">
      <span>Staff:</span>
      <span class="nowrap">${escapeHtml(printedBy)}</span>
    </div>

    <div class="divider"></div>

    <div class="row small">
      <span>Total Utang Charged</span>
      <span class="nowrap">${escapeHtml(formatCurrency(customer.totalUtangCharged, symbol))}</span>
    </div>
    <div class="row small">
      <span>Total Paid</span>
      <span class="nowrap">${escapeHtml(formatCurrency(customer.totalUtangPaid, symbol))}</span>
    </div>
    <div class="row total-row solid-top">
      <span>BALANCE DUE</span>
      <span class="nowrap">${escapeHtml(formatCurrency(customer.utangBalance, symbol))}</span>
    </div>

    <div class="divider"></div>

    <div class="small bold" style="margin-bottom:2px;">LEDGER BREAKDOWN (${ledger.length})</div>
    ${entriesHtml}

    <div class="divider"></div>

    ${settings.receipt.footerMessage ? `<div class="footer">${escapeHtml(settings.receipt.footerMessage)}</div>` : ''}
  </div>
</body>
</html>`;
}
