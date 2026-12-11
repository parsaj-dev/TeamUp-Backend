import { Logger } from '@nestjs/common';

// Services log expected failures (409/500 paths); keep test output readable.
Logger.overrideLogger(false);
