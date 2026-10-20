"use server";

import * as operations from "@/lib/channelOperations";

export async function addChannelToGroup(...args: Parameters<typeof operations.addChannelToGroup>) {
  return operations.addChannelToGroup(...args);
}

export async function getAdminChannels(...args: Parameters<typeof operations.getAdminChannels>) {
  return operations.getAdminChannels(...args);
}

export async function updateAdminChannel(...args: Parameters<typeof operations.updateAdminChannel>) {
  return operations.updateAdminChannel(...args);
}

export async function updateAllAdminChannels(...args: Parameters<typeof operations.updateAllAdminChannels>) {
  return operations.updateAllAdminChannels(...args);
}

export async function deleteAdminChannel(...args: Parameters<typeof operations.deleteAdminChannel>) {
  return operations.deleteAdminChannel(...args);
}

export async function previewChannelsForGroup(...args: Parameters<typeof operations.previewChannelsForGroup>) {
  return operations.previewChannelsForGroup(...args);
}

export async function importChannelsToGroup(...args: Parameters<typeof operations.importChannelsToGroup>) {
  return operations.importChannelsToGroup(...args);
}

export async function removeChannelFromGroup(...args: Parameters<typeof operations.removeChannelFromGroup>) {
  return operations.removeChannelFromGroup(...args);
}

export type { ChannelImportPreviewStatus, ChannelImportPreviewItem, ChannelImportResultItem } from "@/lib/channelOperations";

export async function getAdminUpdateProgress() {
  return operations.getAdminUpdateProgress();
}
