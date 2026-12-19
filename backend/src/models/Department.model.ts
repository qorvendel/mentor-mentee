import { defineModel, Schema, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoDepartment } from '../mongodb/models/Department.model.js';

export interface IDepartment extends LocalDocument {
  code: string;
  name: string;
  hodName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const DepartmentSchema = new Schema<IDepartment>(
  {
    code: {
      type: String,
      required: [true, 'Department code is required'],
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Department name is required'],
      trim: true,
    },
    hodName: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

/** Local store stays first writer; MongoDepartment receives opt-in write-through. */
export const Department = defineHybridModel<IDepartment>(
  'Department',
  defineModel<IDepartment>('Department', DepartmentSchema),
  MongoDepartment
);
