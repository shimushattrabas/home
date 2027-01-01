export const getDashboardNavigationTarget = (path, currentSearch = "") => {
  const destination = new URL(path, "http://dashboard.local");
  return {
    pathname: destination.pathname,
    search: destination.search || currentSearch,
    hash: destination.hash,
  };
};

export const getDashboardNavigationDirection = ({
  fromPath,
  toPath,
  basePath,
  navigation,
}) => {
  const getSectionId = (path) => path
    .slice(basePath.length)
    .split("/")
    .filter(Boolean)[0];
  const fromSection = getSectionId(fromPath);
  const toSection = getSectionId(toPath);
  const fromIndex = navigation.findIndex((item) => item.id === fromSection);
  const toIndex = navigation.findIndex((item) => item.id === toSection);

  if (fromIndex !== -1 && toIndex !== -1 && fromIndex !== toIndex) {
    return toIndex > fromIndex ? 1 : -1;
  }

  const fromDepth = fromPath.split("/").filter(Boolean).length;
  const toDepth = toPath.split("/").filter(Boolean).length;
  return toDepth >= fromDepth ? 1 : -1;
};
