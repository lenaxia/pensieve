import * as outlook from "../domain/outlook";

export const calendarApi = {
  getStatus: () => outlook.getStatus(),
  signIn: () => outlook.signIn(),
  signOut: () => outlook.signOut(),
  getUpcomingMeetings: (
    ...args: Parameters<typeof outlook.getUpcomingMeetings>
  ) => outlook.getUpcomingMeetings(...args),
};
