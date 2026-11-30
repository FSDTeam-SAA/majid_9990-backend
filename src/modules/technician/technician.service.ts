import { StatusCodes } from 'http-status-codes';
import { Types } from 'mongoose';
import AppError from '../../errors/AppError';
import { buildShopScopeFilter } from '../shop/shop.utils';
import { ITechnician } from './technician.interface';
import { Technician } from './technician.model';

const createTechnician = async (userId: string, payload: Partial<ITechnician> = {}) => {
      const name = String(payload.name || '').trim();
      if (!name) {
            throw new AppError('Technician name is required', StatusCodes.BAD_REQUEST);
      }

      const companyName = String(payload.companyName || '').trim();
      const phone = String(payload.phone || '').trim();
      const email = String(payload.email || '').trim().toLowerCase();
      const address = String(payload.address || '').trim();
      const ownerId = new Types.ObjectId(String(userId));
      const shopId = payload.shopId ? new Types.ObjectId(String(payload.shopId)) : null;

      if (email) {
            const existingFilter: Record<string, any> = {
                  userId: ownerId,
                  email,
                  isActive: { $ne: false },
            };
            if (shopId) existingFilter.shopId = shopId;

            const existing = await Technician.findOne(existingFilter);
            if (existing) {
                  const updates: Record<string, any> = {};
                  if (name && name !== existing.name) updates.name = name;
                  if (companyName && companyName !== existing.companyName) updates.companyName = companyName;
                  if (phone && phone !== existing.phone) updates.phone = phone;
                  if (address && address !== existing.address) updates.address = address;
                  if (Object.keys(updates).length > 0) {
                        const updated = await Technician.findByIdAndUpdate(existing._id, updates, { new: true });
                        return updated || existing;
                  }
                  return existing;
            }
      }

      const result = await Technician.create({
            name,
            companyName,
            phone,
            email,
            address,
            userId: ownerId,
            shopId,
            isActive: true,
      });

      return result;
};

const getTechnicians = async (query: {
      userId: string;
      shopId?: string;
      search?: string;
}) => {
      const filter = await buildShopScopeFilter(query.userId, query.shopId, 'userId', 'shopId');
      filter.isActive = { $ne: false };

      if (query.search && query.search.trim()) {
            const escaped = query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const regex = { $regex: escaped, $options: 'i' };
            filter.$and = [
                  {
                        $or: [
                              { name: regex },
                              { companyName: regex },
                              { phone: regex },
                              { email: regex },
                              { address: regex },
                        ],
                  },
            ];
      }

      return Technician.find(filter).sort({ createdAt: -1 }).lean();
};

const updateTechnician = async (id: string, userId: string, payload: Partial<ITechnician>) => {
      if (!Types.ObjectId.isValid(id)) {
            throw new AppError('Invalid technician ID', StatusCodes.BAD_REQUEST);
      }

      const existing = await Technician.findOne({ _id: id, userId: new Types.ObjectId(String(userId)) });
      if (!existing) {
            throw new AppError('Technician not found', StatusCodes.NOT_FOUND);
      }

      const updateData: Record<string, any> = {};
      if (payload.name !== undefined) {
            const trimmed = String(payload.name).trim();
            if (!trimmed) throw new AppError('Technician name is required', StatusCodes.BAD_REQUEST);
            updateData.name = trimmed;
      }
      if (payload.companyName !== undefined) updateData.companyName = String(payload.companyName).trim();
      if (payload.phone !== undefined) updateData.phone = String(payload.phone).trim();
      if (payload.email !== undefined) updateData.email = String(payload.email).trim().toLowerCase();
      if (payload.address !== undefined) updateData.address = String(payload.address).trim();

      return Technician.findByIdAndUpdate(id, updateData, { new: true, runValidators: true });
};

const deleteTechnician = async (id: string, userId: string) => {
      if (!Types.ObjectId.isValid(id)) {
            throw new AppError('Invalid technician ID', StatusCodes.BAD_REQUEST);
      }

      const existing = await Technician.findOne({ _id: id, userId: new Types.ObjectId(String(userId)) });
      if (!existing) {
            throw new AppError('Technician not found', StatusCodes.NOT_FOUND);
      }

      await Technician.findByIdAndDelete(id);
      return null;
};

const technicianService = {
      createTechnician,
      getTechnicians,
      updateTechnician,
      deleteTechnician,
};

export default technicianService;
