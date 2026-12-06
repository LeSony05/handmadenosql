import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { loadEnvironment } from '../../config/environment.js';

@Module({
  imports: [
    MongooseModule.forRootAsync({
      useFactory: () => {
        const { mongodbUri } = loadEnvironment();
        return {
          uri: mongodbUri,
          serverSelectionTimeoutMS: 3000,
        };
      },
    }),
  ],
  exports: [MongooseModule],
})
export class MongodbModule {}
