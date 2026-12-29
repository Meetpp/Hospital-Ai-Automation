import { config } from './config.js';
import { createApp } from './app.js';

createApp().listen(config.PORT, config.HOST, () => {
  console.log(`Claims Desk server on http://${config.HOST}:${config.PORT} (AI: ${config.AI_MODE}, policy: ${config.POLICY_MODE}, email: ${config.EMAIL_MODE})`);
  console.log('Test version: do not enter real patient details.');
});
