import { useRoutes } from "react-router-dom";
import HomeLayout from "../components/layout/HomeLayout";
import Blog from "../pages/Blog";
import BlogPost from "../pages/BlogPost";
import Home from "../pages/Home";
import Legal from "../pages/Legal";
import NotFound from "../pages/NotFound";
import { PATHS } from "./paths";

const routes = [
  {
    element: <HomeLayout />,
    children: [
      { path: PATHS.home, element: <Home /> },
      { path: PATHS.blog, element: <Blog /> },
      { path: PATHS.blogPost, element: <BlogPost /> },
      { path: PATHS.privacy, element: <Legal path={PATHS.privacy} /> },
      { path: PATHS.terms, element: <Legal path={PATHS.terms} /> },
      { path: PATHS.dataHandling, element: <Legal path={PATHS.dataHandling} /> },
      { path: PATHS.cookies, element: <Legal path={PATHS.cookies} /> },
      { path: PATHS.notFound, element: <NotFound /> },
    ],
  },
];

const AppRoutes = () => useRoutes(routes);

export default AppRoutes;
