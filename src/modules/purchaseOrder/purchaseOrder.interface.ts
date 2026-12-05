import { Types } from 'mongoose';

export type TPurchaseOrderStatus = 'draft' | 'sent' | 'partial' | 'received' | 'cancelled';
export type TPurchaseOrderSentVia = 'email' | 'whatsapp' | 'pdf';

export interface IPurchaseOrderItem {
      inventoryId?: Types.ObjectId;
      sku?: string;
      itemName: string;
      currentStock: number;
      orderQuantity: number;
      receivedQuantity: number;
      unitCost: number;
      packSize: number;
}

export interface IPurchaseOrder {
      _id?: Types.ObjectId | string;
      poNumber: string;
      shopkeeperId: Types.ObjectId;
      shopId: Types.ObjectId;
      supplierId?: Types.ObjectId | null;
      supplierName?: string;
      supplierEmail?: string;
      supplierPhone?: string;
      items: IPurchaseOrderItem[];
      notes?: string;
      currency: string;
      subtotal: number;
      status: TPurchaseOrderStatus;
      sentVia?: TPurchaseOrderSentVia | null;
      sentAt?: Date | null;
      expectedDeliveryDate?: Date | null;
      receivedAt?: Date | null;
      createdBy: Types.ObjectId;
      createdAt?: Date;
      updatedAt?: Date;
}
