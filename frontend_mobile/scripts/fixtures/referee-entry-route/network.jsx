export default {
  addEventListener(observer) {
    observer({ isConnected:true, isInternetReachable:true });
    return () => {};
  },
};
