import { CreateTextChannelProps } from "@domain/index.js";

/** Opções do Slack que podem ser definidas por canal em `channelBots[].slack`. */
export interface SlackChannelOptions {
  /** Cria o canal como privado. Padrão: `privateChannels` do getInstance. */
  private?: boolean;
  /** IDs de usuários (`U0123ABCD`) convidados ao criar o canal. Somados aos `members` globais. */
  members?: string[];
}

/** Canal do Slack: as props comuns da lib + opções específicas do Slack. */
export type SlackChannelProps = CreateTextChannelProps & {
  slack?: SlackChannelOptions;
};

export interface GetInstanceArgsSlack {
  /** Bot User OAuth Token (`xoxb-...`). */
  APIToken: string;
  /** Canais a criar ou mapear. Padrão: canais de notificação e erro. */
  channelBots?: SlackChannelProps[];
  /** Exibe logs internos no console. */
  internalLogs?: boolean;
  /** Valida se o token pertence a esse workspace. */
  teamId?: string;
  /** Padrão de `private` para os canais. Padrão: `false` (públicos). */
  privateChannels?: boolean;
  /** IDs de usuários convidados para todos os canais criados. */
  members?: string[];
}
