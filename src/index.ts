import { app } from "./app";
import { config } from "./config/config";
import { logger } from "./utils/logger";

app.listen(config.port, () => {
  logger.info(`store-min-be listening on port ${config.port}`);
});

