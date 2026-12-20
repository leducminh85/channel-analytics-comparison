const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY;

function getErrorLog(error: unknown) {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };
  }

  return { message: String(error) };
}

async function readJsonResponse(response: Response) {
  try {
    return await response.json();
  } catch (error) {
    console.error("[YouTube] Failed to parse JSON response", {
      status: response.status,
      statusText: response.statusText,
      error: getErrorLog(error),
    });
    return null;
  }
}

/**
 * Fetch basic channel metadata from the YouTube Data API.
 */
export async function getChannelStats(channelId: string) {
  if (!YOUTUBE_API_KEY) throw new Error("YOUTUBE_API_KEY is missing");

  console.info("[YouTube] Fetching channel stats", { channelId });

  const response = await fetch(
    `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&id=${channelId}&key=${YOUTUBE_API_KEY}`,
    { signal: AbortSignal.timeout(20000), cache: "no-store" }
  );
  const data = await readJsonResponse(response);

  console.info("[YouTube] Channel stats response", {
    channelId,
    status: response.status,
    ok: response.ok,
    itemCount: Array.isArray(data?.items) ? data.items.length : 0,
    error: data?.error
      ? {
          code: data.error.code,
          message: data.error.message,
          status: data.error.status,
          errors: data.error.errors,
        }
      : null,
  });

  if (!data?.items || data.items.length === 0) {
    throw new Error("Kh\u00f4ng t\u00ecm th\u1ea5y k\u00eanh Youtube");
  }

  const channel = data.items[0];
  return {
    title: channel.snippet.title,
    logo_url: channel.snippet.thumbnails.high?.url || channel.snippet.thumbnails.default.url,
    subscriberCount: parseInt(channel.statistics.subscriberCount) || 0,
    videoCount: parseInt(channel.statistics.videoCount) || 0,
    viewCount: parseInt(channel.statistics.viewCount) || 0,
  };
}

