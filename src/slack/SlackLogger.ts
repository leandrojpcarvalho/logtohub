import { UsersConversationsResponse, WebClient } from "@slack/web-api";
import { Logger } from "@core";
import * as AT from "@domain/index.js";
import * as ST from "./types.js";
import * as utils from "@utils/index.js";
import { BotError } from "@utils/index.js";
import { defaultBotChannels } from "@channels/index.js";
import { SlackTextChannel } from "./SlackTextChannel.js";
import { sanitizeSlackChannelName, toSlackBotError } from "./utils.js";

const CONVERSATIONS_PAGE_LIMIT = 200;

type SlackChannel = NonNullable<UsersConversationsResponse["channels"]>[number];

/**
 * SlackLogger implementation for logging messages to Slack channels.
 *
 * On every start the logger lists only the channels the bot is a member of
 * (`users.conversations`) and creates the missing ones.
 *
 * **Bot Token Scopes:** `chat:write`, `channels:read`, `channels:manage`,
 * `channels:join`. Private channels also need `groups:read` and `groups:write`.
 * Inviting `members` needs `channels:write.invites` / `groups:write.invites`.
 *
 * @example
 * ```typescript
 * const logger = await SlackLogger.getInstance({
 *   APIToken: process.env.SLACK_BOT_TOKEN!,
 *   members: ["U0123ABCD"],
 *   channelBots: [
 *     { name: "deploy", type: ChannelType.BotNotification },
 *     { name: "api", type: ChannelType.BotError, slack: { private: true } },
 *   ],
 * });
 *
 * await logger.awaitReady();
 * ```
 */
export class SlackLogger extends Logger {
  private _clientInstance: WebClient;
  private _teamId: string;
  private _args: ST.GetInstanceArgsSlack;

  private constructor(
    existingChannels: AT.TextChannel[],
    channelsToCreate: AT.CreationChannels,
    client: WebClient,
    teamId: string,
    args: ST.GetInstanceArgsSlack,
  ) {
    super(AT.Platforms.SLACK, existingChannels, args.internalLogs);
    this._clientInstance = client;
    this._teamId = teamId;
    this._args = args;
    this.processChannels(channelsToCreate);
  }

  static async getInstance(
    args: ST.GetInstanceArgsSlack,
  ): Promise<SlackLogger> {
    const client = new WebClient(args.APIToken);

    const auth = await client.auth.test().catch((err) => {
      throw toSlackBotError(err);
    });
    const workspaceId = auth.team_id ?? "";

    if (args.teamId && args.teamId !== workspaceId) {
      throw new BotError(
        `O token pertence ao workspace ${workspaceId}, mas foi informado ${args.teamId}.`,
        AT.BotErrorModules.Instance,
      );
    }

    const wanted: ST.SlackChannelProps[] = args.channelBots ?? defaultBotChannels;
    const includePrivate =
      !!args.privateChannels || wanted.some((ch) => ch.slack?.private);

    const existing = (await this.fetchBotChannels(client, includePrivate)).map(
      (ch) =>
        new SlackTextChannel(
          client,
          ch.id!,
          ch.name!,
          utils.channelTypeResolve(ch.name!),
          workspaceId,
          ch.purpose?.value,
        ),
    );
    const existingNames = new Set(existing.map((ch) => ch.name));

    console.log(
      utils.trimText(`
      ────────────────────────────────────────────
      🤖  Bot conectado com sucesso!
      🪪  Usuário: ${auth.user}
      🌐  Workspace: ${workspaceId} — ${auth.team}
      ────────────────────────────────────────────
    `),
    );

    return new SlackLogger(
      existing,
      {
        channels: wanted.filter(
          (ch) => !existingNames.has(this.buildChannelName(ch)),
        ),
        groupId: workspaceId,
      },
      client,
      workspaceId,
      args,
    );
  }

  async createChannel(
    props: AT.CreateTextChannelProps,
  ): Promise<AT.TextChannel> {
    const slack = (props as ST.SlackChannelProps).slack;
    const name = SlackLogger.buildChannelName(props);

    const { channel } = await this._clientInstance.conversations
      .create({
        name,
        is_private: slack?.private ?? this._args.privateChannels ?? false,
      })
      .catch((err) => {
        throw toSlackBotError(err);
      });

    if (!channel?.id) {
      throw new BotError(
        `O Slack não retornou o id do canal ${name}`,
        AT.BotErrorModules.Instance,
      );
    }

    if (props.description) {
      await this._clientInstance.conversations
        .setPurpose({ channel: channel.id, purpose: props.description })
        .catch(() =>
          this.internalLog(`Não foi possível definir a descrição de ${name}`),
        );
    }

    await this.inviteMembers(channel.id, name, [
      ...(this._args.members ?? []),
      ...(slack?.members ?? []),
    ]);

    return new SlackTextChannel(
      this._clientInstance,
      channel.id,
      name,
      utils.channelTypeResolve(name),
      this._teamId,
      props.description,
    );
  }

  private async inviteMembers(
    channelId: string,
    channelName: string,
    members: string[],
  ): Promise<void> {
    const users = [...new Set(members)];
    if (users.length === 0) return;

    await this._clientInstance.conversations
      .invite({ channel: channelId, users: users.join(","), force: true })
      .catch((err) =>
        console.warn(
          `[logtohub/slack] Falha ao convidar membros para #${channelName}: ${toSlackBotError(err).message}`,
        ),
      );
  }

  private static buildChannelName(props: AT.CreateTextChannelProps): string {
    return sanitizeSlackChannelName(utils.generateChannelName(props));
  }

  /** Lista apenas os canais em que o bot já é membro. */
  private static async fetchBotChannels(
    client: WebClient,
    includePrivate: boolean,
  ): Promise<SlackChannel[]> {
    const channels: SlackChannel[] = [];

    try {
      const pages = client.paginate("users.conversations", {
        types: includePrivate
          ? "public_channel,private_channel"
          : "public_channel",
        exclude_archived: true,
        limit: CONVERSATIONS_PAGE_LIMIT,
      });

      for await (const page of pages) {
        channels.push(...((page as UsersConversationsResponse).channels ?? []));
      }
    } catch (err) {
      throw toSlackBotError(err);
    }

    return channels.filter((ch) => ch.id && ch.name);
  }

  public async destroy(): Promise<void> {
    this.internalLog("SlackLogger destruído com sucesso");
  }
}
