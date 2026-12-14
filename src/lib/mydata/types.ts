export type MydataInvoiceLine = {
  lineNumber: number;
  code: string;
  description: string;
  qty: number;
  /** myDATA measurementUnit kodu (1=adet, 2=kg, …) */
  measurementUnit: string;
  netValue: number;
  unitPrice: number;
  /** 0 | 0.13 | 0.24 */
  vatRate: number;
  vatAmount: number;
};

export type MydataInvoice = {
  mark: string;
  uid: string;
  issueDate: string; // yyyy-MM-dd
  series: string;
  aa: string;
  invoiceType: string;
  /** Düzenleyen (satışta biz / alımda tedarikçi) */
  issuerVat: string;
  issuerName: string;
  /** Karşı taraf (satışta müşteri / alımda genelde biz) */
  counterpartVat: string;
  counterpartName: string;
  totalNet: number;
  totalVat: number;
  totalGross: number;
  lines: MydataInvoiceLine[];
};
