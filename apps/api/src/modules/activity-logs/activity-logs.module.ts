import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ActivityLogsController } from './activity-logs.controller.js';
import {
  ActivityLogsService,
  CASSANDRA_ACTIVITY_STORE,
  CassandraActivityStoreService,
} from './activity-logs.service.js';

@Module({
  imports: [AuthModule],
  controllers: [ActivityLogsController],
  providers: [
    CassandraActivityStoreService,
    {
      provide: CASSANDRA_ACTIVITY_STORE,
      useExisting: CassandraActivityStoreService,
    },
    ActivityLogsService,
  ],
  exports: [ActivityLogsService, CASSANDRA_ACTIVITY_STORE],
})
export class ActivityLogsModule {}
