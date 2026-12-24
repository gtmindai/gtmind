// Every URL on the site. Routes, links and SEO metadata all read from here.
export const PATHS = {
  home: "/",
  blog: "/blog",
  blogPost: "/blog/:slug",
  privacy: "/privacy",
  terms: "/terms",
  dataHandling: "/data-handling",
  cookies: "/cookies",
  notFound: "*",
};

export const blogPostPath = (slug) => PATHS.blogPost.replace(":slug", slug);
