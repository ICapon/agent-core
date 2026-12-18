import { DataSource } from 'typeorm';
import { loadConfig } from '../config/configuration';
import { buildDataSourceOptions } from './data-source';

/** Solo para el CLI de TypeORM (`typeorm migration:generate -d src/database/typeorm.config.ts`). */
export default new DataSource(buildDataSourceOptions(loadConfig().databaseUrl));
