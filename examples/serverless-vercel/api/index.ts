import { createVercelHandler } from "@bunest/core/serverless";
import { AppModule } from "../src/app.module";

const vercel = createVercelHandler(AppModule);

export const GET = vercel.GET;
export const POST = vercel.POST;
export const PUT = vercel.PUT;
export const PATCH = vercel.PATCH;
export const DELETE = vercel.DELETE;
export const handleCron = vercel.handleCron;
export default vercel;
