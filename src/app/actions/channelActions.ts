"use server";

import * as operations from "@/lib/channelOperations";

export async function addChannelsToGroup(...args: Parameters<typeof operations.addChannelsToGroup>) {
  return operations.addChannelsToGroup(...args);
}

export async function dismissImportProblems(...args: Parameters<typeof operations.dismissImportProblems>) {
  return operations.dismissImportProblems(...args);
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

export async function removeChannelFromGroup(...args: Parameters<typeof operations.removeChannelFromGroup>) {
  return operations.removeChannelFromGroup(...args);
}

export async function getAdminUpdateProgress() {
  return operations.getAdminUpdateProgress();
}
