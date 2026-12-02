const extraEncodes: [RegExp, string][] = [
  [/\(/g, '%28'],
  [/\)/g, '%29'],
  [/!/g, '%21'],
  [/\*/g, '%2A'],
];

export const encodeURIExtraParams = (string: string): string => {
  let finalString = encodeURIComponent(string);

  extraEncodes.forEach((encode) => {
    finalString = finalString.replace(encode[0], encode[1]);
  });

  return finalString;
};

/**
 * Builds the SWR key for one page of a paged discover endpoint, or null once
 * the previous page was the last one.
 */
export const getDiscoverPageKey = (
  endpoint: string,
  options: unknown,
  pageIndex: number,
  previousPageData?: { totalPages: number } | null
): string | null => {
  if (previousPageData && pageIndex + 1 > previousPageData.totalPages) {
    return null;
  }

  const params: Record<string, unknown> = {
    page: pageIndex + 1,
    ...(options as Record<string, unknown> | undefined),
  };

  const finalQueryString = Object.keys(params)
    .map(
      (paramKey) =>
        `${paramKey}=${encodeURIExtraParams(params[paramKey] as string)}`
    )
    .join('&');

  return `${endpoint}?${finalQueryString}`;
};
