/** The district this copy is set up for, read from the district pack and validated once. */
import districtJson from '@district/district.json';
import { DistrictSchema } from '@/domain/district';

export const district = DistrictSchema.parse(districtJson);
