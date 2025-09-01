// IMPORTANT: You need to create a Reddit application to get a Client ID.
// Go to: https://www.reddit.com/prefs/apps
// Create a new app, select "script" type.
// Add a "redirect uri" pointing to where your app is hosted (e.g., http://localhost:3000 or your live URL).
// Copy the Client ID and Redirect URI below.
export const REDDIT_CLIENT_ID = 'YOUR_REDDIT_CLIENT_ID'; // <-- REPLACE THIS
export const REDDIT_REDIRECT_URI = 'http://localhost:3000'; // <-- REPLACE THIS with your app's URL

const REDDIT_SCOPES = ['identity', 'submit'].join(',');

export const getAuthUrl = (state: string): string => {
  const params = new URLSearchParams({
    client_id: REDDIT_CLIENT_ID,
    response_type: 'token',
    state: state,
    redirect_uri: REDDIT_REDIRECT_URI,
    scope: REDDIT_SCOPES,
  });
  return `https://www.reddit.com/api/v1/authorize?${params.toString()}`;
};

export const getUser = async (token: string): Promise<string> => {
  const response = await fetch('https://oauth.reddit.com/api/v1/me', {
    headers: {
      'Authorization': `bearer ${token}`,
    },
  });
  if (!response.ok) {
    throw new Error('Failed to fetch Reddit user data.');
  }
  const data = await response.json();
  return data.name;
};

interface SubmitPostArgs {
  token: string;
  subreddit: string;
  title: string;
  body: string;
  flairId: string;
}

export const submitPost = async ({ token, subreddit, title, body, flairId }: SubmitPostArgs): Promise<void> => {
  const params = new URLSearchParams({
    api_type: 'json',
    sr: subreddit.startsWith('r/') ? subreddit.substring(2) : subreddit,
    title,
    text: body,
    kind: 'self',
    flair_id: flairId,
  });

  const response = await fetch('https://oauth.reddit.com/api/submit', {
    method: 'POST',
    headers: {
      'Authorization': `bearer ${token}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params.toString(),
  });

  const data = await response.json();
  
  if (!response.ok || (data.json && data.json.errors.length > 0)) {
    const errorMessage = data.json?.errors[0]?.[1] || 'Unknown error during submission.';
    console.error('Reddit API Error:', data.json?.errors);
    throw new Error(`Reddit API Error: ${errorMessage}`);
  }
};
