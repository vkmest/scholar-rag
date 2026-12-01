import { handleRewrite } from "../server/handlers.js";

export const POST = (request: Request) => handleRewrite(request);
