import type { MessageKey } from "./messages/en";

/**
 * Server actions and validation return English sentences. This table maps the known ones
 * to message keys so the form can show them in the visitor's language. Any text not
 * listed (for example a generic validation message) is shown as it came.
 */
export const SERVER_MESSAGE_KEYS: Record<string, MessageKey> = {
  "Something went wrong. Please try again.": "msg.generic",
  "You have sent several submissions in a short time. Please wait a few minutes and try again.": "msg.rate",
  "Please check the highlighted fields.": "msg.check",
  "Please choose a reason for the report.": "msg.reason",
  "Thank you. Your update will be published once a moderator has reviewed it.": "msg.noteHeld",
  "Your update has been added.": "msg.noteAdded",
  "Thank you. A moderator will review this record.": "msg.reported",
  "Message received. If the person who posted this record left contact details, a moderator will pass your message on. We never share their details publicly.": "msg.contactSent",
  "Missing record id.": "msg.noId",
  "This record can only be removed from the device that created it.": "msg.removeDevice",
  "Your record has been removed from public view.": "msg.removed",
  "Please enter a name.": "msg.enterName",
  "Please tell us who is reporting.": "msg.whoReporting",
  "You must confirm consent before publishing.": "msg.consent",
  "Please write a short note.": "msg.shortNote",
  "Please add your name.": "msg.addName",
  "Add a phone number or email so they can reach you.": "msg.addContact",
  "Please write a message.": "msg.writeMessage",
};
