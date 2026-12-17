import { Bot, Context } from 'grammy';
import { AppConfig } from '../utils/config';
import { DatabaseManager } from '../database/db';
import { WorkspaceService } from '../services/workspaceService';
import { TelegramTopicManager } from '../services/telegramTopicManager';
import { ConversationService, ConversationSummary } from '../services/conversationService';
import { AgyStreamService } from '../services/agyStreamService';
import { ModelOption, ModelService, FALLBACK_MODELS } from '../services/modelService';

export { ModelOption };

export const AVAILABLE_MODELS: ModelOption[] = FALLBACK_MODELS;

export interface BotServices {
    bot: Bot;
    config: AppConfig;
    db: DatabaseManager;
    workspaceService: WorkspaceService;
    topicManager: TelegramTopicManager;
    convService: ConversationService;
    agyService: AgyStreamService;
    modelService: ModelService;
    convCache: Map<string, ConversationSummary>;
    getChannelKey: (ctx: Context, overrideThreadId?: number) => string;
    resolveWorkspace: (channelKey: string) => string;
    createConversationTopic: (ctx: Context, title: string) => Promise<number | undefined>;
    executeTurnWithStatus: (
        channelKey: string,
        workspacePath: string,
        userPrompt: string,
        chatId: number,
        threadId: number | undefined,
        statusMsgId: number
    ) => Promise<void>;
    processNextQueuedTurn: (channelKey: string) => Promise<void>;
}
