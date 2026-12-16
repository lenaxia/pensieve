import { ChatBedrockConverse } from "@langchain/aws";
import { ChatOllama } from "@langchain/ollama";
import { ChatOpenAI } from "@langchain/openai";
import * as settings from "./settings";
import { pullModel } from "./ollama";

type LlmProvider = "ollama" | "openai" | "bedrock";

export const getConfiguredChatModel = async ({
  model,
  provider,
}: {
  model: string;
  provider: LlmProvider;
}) => {
  const { providers } = await settings.getSettings();

  switch (provider) {
    case "ollama":
      await pullModel(model, providers.ollama.baseUrl);
      return new ChatOllama({
        baseUrl: providers.ollama.baseUrl,
        model,
      });
    case "openai":
      return new ChatOpenAI({
        apiKey: providers.openai.apiKey,
        model,
        ...(providers.openai.useCustomUrl && providers.openai.baseURL
          ? { configuration: { baseURL: providers.openai.baseURL } }
          : {}),
      });
    case "bedrock":
      // Credentials are never stored here; they are resolved through the AWS
      // SDK default credential chain (SSO session, credential_process,
      // web identity, environment). An optional profile name selects a
      // specific entry from ~/.aws/config.
      return new ChatBedrockConverse({
        model,
        region: providers.bedrock.region,
        ...(providers.bedrock.profile
          ? { profile: providers.bedrock.profile }
          : {}),
      });
    default:
      throw new Error(`Invalid LLM provider: ${provider}`);
  }
};
