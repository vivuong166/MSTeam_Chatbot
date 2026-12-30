import { Router } from "express";
import {
  getBotControlOverview,
  getBotControlStatus,
  recordManualTranscript,
  updateBotControlSettings,
  updateBotControlStatus
} from "./botControl.controller";
import { requireAdminKey } from "../middleware/adminAuth";
import { geminiControl } from "../services/geminiControl";
import { geminiClient } from "../services/geminiClient";
import { AppError } from "../utils/appError";

export const botControlRouter = Router();

botControlRouter.use("/bot-control", requireAdminKey);

botControlRouter.get("/bot-control/status", getBotControlStatus);
botControlRouter.post("/bot-control/status", updateBotControlStatus);
botControlRouter.get("/bot-control/overview", getBotControlOverview);
botControlRouter.post("/bot-control/settings", updateBotControlSettings);
botControlRouter.post("/bot-control/transcript", recordManualTranscript);

botControlRouter.get("/bot-control/gemini", async (_req, res, next) => {
  try { res.json({ settings: await geminiControl.settings(), stats: await geminiControl.stats(), limits: await geminiControl.displayLimits(),
    activity: await geminiControl.activity() }); }
  catch (error) { next(error); }
});
botControlRouter.post("/bot-control/gemini/display-limit", async (req, res, next) => {
  try {
    const { model, limit } = req.body || {};
    if (typeof model !== "string" || !/^gemini-[a-z0-9.-]{1,80}$/.test(model) ||
        !(limit === null || Number.isInteger(limit) && limit > 0 && limit <= 10000000))
      throw new AppError(400, "INVALID_REQUEST", "Hạn mức hiển thị không hợp lệ.");
    const settings = await geminiControl.settings();
    if (![settings.primaryModel, ...settings.fallbackModels].includes(model))
      throw new AppError(400, "INVALID_REQUEST", "Hãy chọn và lưu model trước.");
    await geminiControl.setDisplayLimit(model, limit);
    res.json({ model, limit });
  } catch (error) { next(error); }
});
botControlRouter.get("/bot-control/gemini/models", async (_req, res, next) => {
  try { res.json({ models: await geminiControl.availableModels() }); }
  catch (error) { next(error); }
});
botControlRouter.post("/bot-control/gemini", async (req, res, next) => {
  try {
    const { primaryModel, fallbackModels, autoFallback } = req.body || {};
    const validName = (name: unknown): name is string => typeof name === "string" && /^gemini-[a-z0-9.-]{1,80}$/.test(name);
    if (!validName(primaryModel) || !Array.isArray(fallbackModels) || fallbackModels.length > 3 ||
        !fallbackModels.every(validName) || typeof autoFallback !== "boolean" ||
        new Set([primaryModel, ...fallbackModels]).size !== fallbackModels.length + 1 ||
        (autoFallback && fallbackModels.length === 0)) throw new AppError(400, "INVALID_REQUEST", "Cấu hình model không hợp lệ.");
    const available = await geminiControl.availableModels();
    if (![primaryModel, ...fallbackModels].every(name => available.includes(name)))
      throw new AppError(400, "INVALID_REQUEST", "Model không có trong danh sách của Google.");
    const settings = { primaryModel, fallbackModels, autoFallback };
    await geminiControl.save(settings);
    geminiClient.resetRouting();
    geminiControl.selectModel(settings.primaryModel);
    res.json({ settings });
  } catch (error) { next(error); }
});
