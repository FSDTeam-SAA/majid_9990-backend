import { Types } from 'mongoose';

export interface ISupplier {
  _id: string;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  leadTimeDays?: number;
  isActive: boolean;
  createdBy: Types.ObjectId;
  shopId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
