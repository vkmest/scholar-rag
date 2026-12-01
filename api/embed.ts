import { handleEmbed } from "../server/handlers.js";

export const POST = (request: Request) => handleEmbed(request);
