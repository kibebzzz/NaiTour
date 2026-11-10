import { app } from "./app.ts";
import { env } from "./config/env.ts";

app.listen(env.API_PORT, env.API_HOST, () => {
  console.log(`NaiTour API listening on http://${env.API_HOST}:${env.API_PORT}`);
});
