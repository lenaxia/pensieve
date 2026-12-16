import { FC, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormContext } from "react-hook-form";
import * as Tabs from "@radix-ui/react-tabs";
import {
  Box,
  Button,
  Flex,
  Heading,
  RadioCards,
  Spinner,
  Text,
} from "@radix-ui/themes";
import { Settings } from "../../types";
import { QueryKeys } from "../../query-keys";
import { calendarApi } from "../api";
import { SettingsSwitchField } from "./settings-switch-field";
import { SettingsTextField } from "./settings-text-field";
import { SettingsTab } from "./tabs";

export const CalendarSettings: FC = () => {
  const form = useFormContext<Settings>();
  const queryClient = useQueryClient();
  const [signingIn, setSigningIn] = useState(false);
  const enabled = form.watch("calendar.enabled");

  const { data: status, refetch } = useQuery({
    queryKey: [QueryKeys.Calendar],
    queryFn: calendarApi.getStatus,
    refetchInterval: signingIn ? 2000 : false,
  });

  const refreshStatus = async () => {
    await queryClient.invalidateQueries({ queryKey: [QueryKeys.Calendar] });
    await refetch();
  };

  const handleSignIn = async () => {
    setSigningIn(true);
    try {
      await calendarApi.signIn();
    } finally {
      setSigningIn(false);
      await refreshStatus();
    }
  };

  const handleSignOut = async () => {
    await calendarApi.signOut();
    await refreshStatus();
  };

  return (
    <Tabs.Content value={SettingsTab.Calendar}>
      <Heading>Outlook Calendar</Heading>
      <Text as="p" mb="1rem">
        Pensieve can read your Microsoft Outlook calendar to fill in the meeting
        name and invitees automatically, and to prompt (or automatically start)
        a recording when a scheduled meeting is about to start.
      </Text>
      <Text as="p" mb="1rem">
        Setup: register a Microsoft Entra ID app registration as a public
        client, add delegated permissions <code>Calendars.Read</code> and{" "}
        <code>User.Read</code> (with admin consent if required), and paste its
        client ID below. Sign-in happens through a device code flow; tokens are
        cached locally and refreshed automatically. No passwords or long-lived
        secrets are stored.
      </Text>

      <SettingsSwitchField
        label="Enable Outlook calendar integration"
        form={form}
        field="calendar.enabled"
      />

      <SettingsTextField
        label="Client ID"
        description="Application (client) ID of your Entra ID app registration."
        {...form.register("calendar.clientId")}
      />

      <SettingsTextField
        label="Tenant"
        description="'organizations' (any work/school account), 'common', or a specific tenant ID."
        {...form.register("calendar.tenant")}
      />

      {enabled && (
        <>
          <Heading mt="4rem" as="h2" size="4">
            Account
          </Heading>
          <Text as="p" mt="1rem">
            {status?.signedIn
              ? `Signed in as ${status.account?.name ?? ""} (${status.account?.email ?? ""})`
              : status?.deviceCodeMessage
                ? status.deviceCodeMessage
                : status?.error
                  ? `Calendar error: ${status.error}`
                  : status?.clientIdConfigured
                    ? "Not signed in."
                    : "Configure a client ID to enable sign-in."}
          </Text>

          <Flex gap="2" mt="2">
            {status?.signedIn ? (
              <Button type="button" variant="surface" onClick={handleSignOut}>
                Sign out
              </Button>
            ) : (
              <Button
                type="button"
                disabled={!status?.clientIdConfigured || signingIn}
                onClick={handleSignIn}
              >
                {signingIn && <Spinner size="1" />} Sign in with Microsoft
              </Button>
            )}
          </Flex>

          <Heading mt="4rem" as="h2" size="4">
            Scheduled recordings
          </Heading>
          <Text as="p" mb="1rem">
            When a calendar meeting is about to start, Pensieve can show a
            prompt to start recording, or start automatically. The meeting name
            and invitees are stored with the recording either way.
          </Text>

          <Box position="relative">
            <RadioCards.Root
              defaultValue={form.getValues().calendar.startBehavior}
              onValueChange={(value) =>
                form.setValue(
                  "calendar.startBehavior",
                  value as "off" | "prompt" | "auto",
                )
              }
              columns={{ initial: "1", xs: "1", sm: "3", md: "3", lg: "6" }}
              mt="1rem"
            >
              <RadioCards.Item value="off">
                <Flex direction="column" width="100%">
                  <Text weight="bold">Off</Text>
                  <Text>Only fill in details on demand</Text>
                </Flex>
              </RadioCards.Item>
              <RadioCards.Item value="prompt">
                <Flex direction="column" width="100%">
                  <Text weight="bold">Prompt</Text>
                  <Text>Ask before starting a recording</Text>
                </Flex>
              </RadioCards.Item>
              <RadioCards.Item value="auto">
                <Flex direction="column" width="100%">
                  <Text weight="bold">Automatic</Text>
                  <Text>Start recordings without asking</Text>
                </Flex>
              </RadioCards.Item>
            </RadioCards.Root>
          </Box>

          <SettingsTextField
            label="Prompt lead time (minutes)"
            description="How long before the meeting start time the prompt appears."
            type="number"
            min="0"
            max="60"
            {...form.register("calendar.promptLeadMinutes")}
          />

          <SettingsTextField
            label="Late join grace (minutes)"
            description="Meetings that started up to this many minutes ago are still considered for a prompt."
            type="number"
            min="1"
            max="60"
            {...form.register("calendar.lateJoinGraceMinutes")}
          />

          <SettingsSwitchField
            label="End recording at the meeting end time"
            description="Sets the automatic stop timer to the scheduled end of the meeting."
            form={form}
            field="calendar.autoEndAtEventEnd"
          />

          <SettingsTextField
            label="Poll interval (seconds)"
            description="How often the calendar is checked for upcoming meetings."
            type="number"
            min="15"
            max="3600"
            {...form.register("calendar.pollIntervalSeconds")}
          />
        </>
      )}
    </Tabs.Content>
  );
};
