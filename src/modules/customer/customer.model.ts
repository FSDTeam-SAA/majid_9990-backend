import { model, Schema } from 'mongoose';
import { ICustomer } from './customer.interface';

const customerSchema = new Schema<ICustomer>(
      {
            firstName: { type: String, required: true, trim: true },
            lastName: { type: String, trim: true },
            email: { type: String, trim: true, lowercase: true },
            phone: { type: String, trim: true },
            address: { type: String, trim: true },
            postcode: { type: String, trim: true },
            storeCreditBalance: { type: Number, default: 0, min: 0 },
            shopkeeperId: { type: Schema.Types.ObjectId, ref: 'User' },
            shopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
            salesMethod: { type: String, trim: true },
            actualSalePrice: { type: Number },
            paymentType: { type: String, trim: true },
            alreadyPaid: { type: Number },
            customerId: { type: String, trim: true },
            bankName: { type: String, trim: true },
            accountHolderName: { type: String, trim: true },
            accountNumber: { type: String, trim: true },
            sortCode: { type: String, trim: true },
      },
      { 
            timestamps: true,
            versionKey: false,
      }
);

customerSchema.index({ shopkeeperId: 1, createdAt: -1 });
customerSchema.index({ shopId: 1, createdAt: -1 });
customerSchema.index({ shopkeeperId: 1, customerId: 1 });

export const Customer = model<ICustomer>('Customer', customerSchema);
