import Fastify from "fastify";
import { healthRoutes } from "./routes/health.js";
import helmet from '@fastify/helmet'
import cors from '@fastify/cors'

//INFO: Routes
import { authRoute } from "./routes/auth.js";
import { adminRoutes } from './routes/admin.js'
import { usersRoutes } from "./routes/users.js";
import { postsRoute } from "./routes/posts.js";
import { env } from "./config/env.js";
export async function buildApp() {
  const app = Fastify({
   logger: true,
  });

  //NOTE: Fastify plugins
  await app.register(helmet)
  await app.register(cors, {
    origin: env.FRONTEND_URL,
    credentials: true,
    methods: [
        "GET",
        "POST",
        "PATCH",
        "DELETE",
        "OPTIONS"
    ]
  })
  await app.register(healthRoutes);
  await app.register(authRoute)
  await app.register(adminRoutes)
  await app.register(usersRoutes)
  await app.register(postsRoute)
  return app;
}
