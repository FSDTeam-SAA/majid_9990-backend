import { model, Schema } from 'mongoose';
import { ITechnician } from './technician.interface';

const technicianSchema = new Schema<ITechnician>(
      {
            name: { type: String, required: true, trim: true },
            companyName: { type: String, trim: true, default: '' },
            phone: { type: String, trim: true, default: '' },
            email: { type: String, trim: true, lowercase: true, default: '' },
            address: { type: String, trim: true, default: '' },
            userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
            shopId: { type: Schema.Types.ObjectId, ref: 'Shop', default: null },
            isActive: { type: Boolean, default: true },
      },
      {
            timestamps: true,
            versionKey: false,
      }
);

technicianSchema.index({ userId: 1, createdAt: -1 });
technicianSchema.index({ shopId: 1, createdAt: -1 });

export const Technician = model<ITechnician>('Technician', technicianSchema);
