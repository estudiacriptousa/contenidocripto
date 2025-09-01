import { GoogleGenAI, Type } from "@google/genai";
import type { GroundingChunk } from '../types';

if (!process.env.API_KEY) {
  throw new Error("API_KEY environment variable is not set.");
}

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

const getSearchQueryForTheme = (theme: string, keyword: string): string => {
  switch (theme) {
    case 'roles':
      return `Detailed information, responsibilities, and recent job market trends for the role: "${keyword}" in the Web3 ecosystem.`;
    case 'business':
      return `In-depth business analysis, tokenomics, and competitive landscape for the Web3 project: "${keyword}".`;
    case 'news':
      return `Latest news about "${keyword}" and its impact on jobs and careers for developers, community managers, and other roles in the Web3 space.`;
    default:
      return `Latest news and trends about "${keyword}".`;
  }
};

const getDiscoveryPromptForTheme = (theme: string): string => {
  const baseInstruction = "Return ONLY the name of the topic as a clean string, with no extra text or formatting.";
  switch (theme) {
    case 'roles':
      return `Using Google Search, identify a specific Web3 job role that is currently in high demand or seeing significant discussion online. Examples of good topics include 'ZK Proof Engineer' or 'Smart Contract Auditor'. ${baseInstruction}`;
    case 'business':
      return `Using Google Search, identify a specific Web3 project, protocol, or company that is currently trending due to a recent launch, major partnership, or significant market movement. Examples of good topics include 'EigenLayer' or 'Farcaster'. ${baseInstruction}`;
    case 'news':
      return `Using Google Search, identify a specific, recent, and significant news event in the Web3 space impacting the ecosystem. Examples of good topics include 'SEC decision on Ethereum ETF' or 'Solana network performance updates'. ${baseInstruction}`;
    default:
      return `Find a trending topic in Web3. ${baseInstruction}`;
  }
};


export const discoverTrendingKeyword = async (theme: string): Promise<string> => {
    try {
        const prompt = getDiscoveryPromptForTheme(theme);
        const response = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: prompt,
            config: {
                tools: [{ googleSearch: {} }],
                temperature: 0.1,
            },
        });

        const candidate = response.candidates?.[0];
        const text = response.text;

        // More robust check for empty, invalid or incomplete responses
        if (candidate?.finishReason !== 'STOP' || !text || text.trim() === '') {
            console.error("AI response for keyword discovery was invalid or incomplete.", {
                finishReason: candidate?.finishReason,
                response
            });
            const reason = candidate?.finishReason !== 'STOP' ? `finished unexpectedly (${candidate?.finishReason})` : 'was empty';
            throw new Error(`AI response ${reason}. Let's try again.`);
        }

        // Clean up the response to get just the keyword
        return text.trim().replace(/["*]/g, '');
    } catch (error) {
        console.error("Error discovering keyword:", error);
        throw new Error("AI failed to find a trending topic. Please try again.");
    }
};


export const searchNews = async (theme: string, keyword: string): Promise<{ text: string; sources: GroundingChunk[] }> => {
  try {
    const query = getSearchQueryForTheme(theme, keyword);
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: `Summarize the following topic: "${query}". Provide a concise overview of the key points, recent developments, and expert opinions. Extract factual data, statistics, and key quotes.`,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const candidate = response.candidates?.[0];
    const text = response.text;

    if (candidate?.finishReason !== 'STOP' || !text || text.trim() === '') {
      console.error("AI failed to find context information for the keyword.", {
        finishReason: candidate?.finishReason,
        response,
      });
      throw new Error("AI could not find enough information on the topic to proceed.");
    }

    const sources = (candidate?.groundingMetadata?.groundingChunks as GroundingChunk[]) || [];

    return { text, sources };
  } catch (error) {
    console.error("Error searching news:", error);
    throw new Error("Failed to fetch news from the AI. Please check your connection and API key.");
  }
};

const getPromptForTheme = (theme: string, context: string, keyword: string, affiliateLink: string): string => {
  const linkInstruction = affiliateLink
    ? `At the end of the post, add a call to action. Naturally weave in this affiliate link: ${affiliateLink}. For example, you could say 'For those interested in diving deeper into this topic, you can find great resources here:' or 'To start your career in Web3, check out these courses:' followed by the link.`
    : 'Do not include any external links unless they were in the provided context.';

  const basePrompt = `
    Based on the following information about "${keyword}":
    ---
    ${context}
    ---
    Your task is to act as a Web3 content creator for Reddit. Create content for an engaging and detailed Reddit post.
    
    Instructions:
    - The post body must be well-structured, clear, and easy to read.
    - The title should be catchy and descriptive.
    - Use Reddit-flavored markdown for the body (e.g., **bold**, *italics*, bullet points with \`-\` or \`*\`, and line breaks for paragraphs).
    - Your tone should be informative and authoritative, but also accessible to a general audience interested in Web3.
    - Base your response STRICTLY on the provided context. Do not invent facts or data.
    - ${linkInstruction}
    - You must return a JSON object with two keys: "title" and "body".
  `;

  switch (theme) {
    case 'roles':
      return `${basePrompt}\n\nThe post should be a detailed overview of the "${keyword}" role. Cover key responsibilities, required skills, salary expectations (if data is available), and future outlook for this career path in Web3.`;
    case 'business':
      return `${basePrompt}\n\nThe post should be a business analysis of "${keyword}". Discuss its value proposition, business model, tokenomics, key competitors, and potential for growth.`;
    case 'news':
      return `${basePrompt}\n\nThe post should analyze the news about "${keyword}" focusing specifically on its impact on the job market. Who benefits? What new roles might be created? What skills are now in higher demand?`;
    default:
      return basePrompt;
  }
};

const postSchema = {
    type: Type.OBJECT,
    properties: {
        title: {
            type: Type.STRING,
            description: "A catchy and descriptive title for the Reddit post."
        },
        body: {
            type: Type.STRING,
            description: "The full content of the Reddit post in Markdown format."
        }
    },
    required: ["title", "body"],
};


export const generatePost = async (theme: string, keyword: string, context: string, affiliateLink: string): Promise<{title: string; body: string}> => {
  try {
    const fullPrompt = getPromptForTheme(theme, context, keyword, affiliateLink);

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: fullPrompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: postSchema,
      },
    });

    const candidate = response.candidates?.[0];
    const text = response.text;

    if (candidate?.finishReason !== 'STOP' || !text || text.trim() === '') {
      console.error("AI failed to generate post content.", {
        finishReason: candidate?.finishReason,
        response,
      });
      throw new Error("AI created an empty or incomplete post. Please try generating again.");
    }

    return JSON.parse(text);
  } catch (error) {
    console.error("Error generating post:", error);
    if (error instanceof SyntaxError) {
      throw new Error("Failed to parse the AI's response. The format was invalid.");
    }
    throw new Error("Failed to generate post. The AI model might be experiencing issues.");
  }
};
