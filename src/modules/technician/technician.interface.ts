import { Types } from 'mongoose';

export interface ITechnician {
      _id?: Types.ObjectId;
      name: string;
      companyName?: string;
      phone?: string;
      email?: string;
      address?: string;
      userId: Types.ObjectId;
      shopId?: Types.ObjectId | null;
      isActive?: boolean;
}
