import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { RefreshCw, ShieldCheck } from "lucide-react";

import "../css/Welcome.css";
import { apiRequest, clearToken, getToken } from "../api/client";
import { waitForBackend } from "../utils/backendStartup";
import { getDashboardPathForAccount } from "../utils/sessionRouting";
import loadingScreen from "../data/loadingScreen.json";

function shuffleImageIndices(excluded = [], avoidFirst = null) {
  const excludedSet = new Set(excluded);
  const indices = loadingScreen.images
    .map((_, index) => index)
    .filter((index) => !excludedSet.has(index));

  for (let index = indices.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [indices[index], indices[randomIndex]] = [indices[randomIndex], indices[index]];
  }

  if (indices.length > 1 && indices[0] === avoidFirst) {
    [indices[0], indices[1]] = [indices[1], indices[0]];
  }

  return indices;
}

function Welcome() {
  const navigate = useNavigate();
  const reduceMotion = useReducedMotion();
  const [imageOrder, setImageOrder] = useState(() => shuffleImageIndices());
  const [deckPosition, setDeckPosition] = useState(0);
  const startupStartedRef = useRef(false);
  const [loadedImages, setLoadedImages] = useState([]);
  const [failedImages, setFailedImages] = useState([]);
  const loadedImagesRef = useRef(new Set());
  const failedImagesRef = useRef(new Set());
  const [status, setStatus] = useState("Checking server...");
  const [connectionError, setConnectionError] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const currentImageIndex = imageOrder[deckPosition] ?? null;
  const [selectedTip, setSelectedTip] = useState(null);
  const currentSlide =
    currentImageIndex !== null && loadedImages.includes(currentImageIndex)
      ? loadingScreen.images[currentImageIndex]
      : null;
  const mobileMotionClass =
    !reduceMotion && currentImageIndex !== null
      ? ` intro-mobile-motion-${currentImageIndex % 4}`
      : "";

  useEffect(() => {
    let active = true;
    const imageRequests = [];
    const pendingIndices = imageOrder.filter(
      (index) => !loadedImagesRef.current.has(index) && !failedImagesRef.current.has(index),
    );
    let nextPendingIndex = 0;

    const preloadNextImage = () => {
      if (!active || nextPendingIndex >= pendingIndices.length) return;
      const index = pendingIndices[nextPendingIndex];
      nextPendingIndex += 1;
      const { url } = loadingScreen.images[index];
      const image = new Image();
      imageRequests.push(image);
      let settled = false;

      const finish = (success) => {
        if (settled) return;
        settled = true;
        if (active && success) {
          loadedImagesRef.current.add(index);
          setLoadedImages([...loadedImagesRef.current].sort((a, b) => a - b));
        } else if (active) {
          failedImagesRef.current.add(index);
          setFailedImages([...failedImagesRef.current].sort((a, b) => a - b));
        }
        preloadNextImage();
      };

      image.onload = () => {
        image.decode()
          .then(() => finish(true))
          .catch(() => finish(image.complete && image.naturalWidth > 0));
      };
      image.onerror = () => finish(false);
      image.src = url;
      if (image.complete && image.naturalWidth > 0) {
        image.decode()
          .then(() => finish(true))
          .catch(() => finish(image.complete && image.naturalWidth > 0));
      }
    };

    preloadNextImage();

    return () => {
      active = false;
      imageRequests.forEach((image) => {
        image.onload = null;
        image.onerror = null;
        if (!image.complete) image.src = "";
      });
    };
  }, [imageOrder]);

  useEffect(() => {
    if (currentImageIndex === null || !failedImages.includes(currentImageIndex)) return;
    let nextPosition = deckPosition + 1;
    while (
      nextPosition < imageOrder.length &&
      failedImagesRef.current.has(imageOrder[nextPosition])
    ) {
      nextPosition += 1;
    }

    if (nextPosition < imageOrder.length) {
      setDeckPosition(nextPosition);
      return;
    }

    setImageOrder(shuffleImageIndices([...failedImagesRef.current]));
    setDeckPosition(0);
  }, [currentImageIndex, deckPosition, failedImages, imageOrder]);

  useEffect(() => {
    if (currentSlide === null) return undefined;
    const intervalId = window.setInterval(() => {
      let nextPosition = deckPosition + 1;
      while (
        nextPosition < imageOrder.length &&
        failedImagesRef.current.has(imageOrder[nextPosition])
      ) {
        nextPosition += 1;
      }

      if (nextPosition >= imageOrder.length) {
        setImageOrder(shuffleImageIndices([...failedImagesRef.current], currentImageIndex));
        setDeckPosition(0);
        return;
      }

      if (loadedImagesRef.current.has(imageOrder[nextPosition])) {
        setDeckPosition(nextPosition);
      }
    }, 10000);
    return () => window.clearInterval(intervalId);
  }, [currentImageIndex, currentSlide, deckPosition, imageOrder]);

  useEffect(() => {
    if (currentSlide === null) return;
    const tips = currentSlide.tips;
    setSelectedTip({
      imageIndex: currentImageIndex,
      tipIndex: Math.floor(Math.random() * tips.length),
    });
  }, [currentImageIndex, currentSlide]);

  useEffect(() => {
    if (startupStartedRef.current) return;
    startupStartedRef.current = true;

    const start = async () => {
      setConnectionError("");

      try {
        await waitForBackend({ onStatus: (nextStatus) => {
          setStatus(nextStatus);
        } });
      } catch (error) {
        setConnectionError(error.message || "Unable to connect to the server.");
        setStatus("Connection problem");
        return;
      }

      const token = getToken();
      if (!token) {
        navigate("/login", { replace: true });
        return;
      }

      setStatus("Verifying session...");

      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          const session = await apiRequest("/api/auth/me", { token });

          const path = getDashboardPathForAccount(session?.account);
          if (!path) {
            clearToken();
            navigate("/login", { replace: true });
            return;
          }

          setStatus("Welcome back!");
          navigate(path, { replace: true });
          return;
        } catch (error) {
          if (error.status === 401 || error.status === 403) {
            clearToken();
            navigate("/login", { replace: true });
            return;
          }

          if (attempt < 3) {
            await new Promise((resolve) => window.setTimeout(resolve, 1000));
          } else {
            setConnectionError(error.message || "Unable to verify your session.");
            setStatus("Connection problem");
          }
        }
      }
    };

    start();
  }, [navigate, retryKey]);

  const retry = () => {
    startupStartedRef.current = false;
    setStatus("Checking server...");
    setConnectionError("");
    setRetryKey((value) => value + 1);
  };

  return (
    <motion.main
      className="intro-page"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35 }}
    >
      <div className="intro-backdrop" aria-hidden="true">
        <AnimatePresence initial={false}>
          {currentSlide && (
            <motion.div
              key={currentSlide.url}
              className={`intro-backdrop-image${reduceMotion ? " intro-backdrop-image-static" : ""}${mobileMotionClass}`}
              style={{ backgroundImage: `url("${currentSlide.url}")` }}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduceMotion ? 0.2 : 1.2, ease: "easeInOut" }}
            />
          )}
        </AnimatePresence>
      </div>
      <div className="intro-backdrop-shade" aria-hidden="true" />

      <header className="intro-brand-corner">
        <motion.div
          className="intro-brand"
          initial={{ y: 18, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.15, duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
        >
          <h1>শিমু ছাত্রাবাস</h1>
        </motion.div>
      </header>

      <footer className="loading-screen-footer" aria-live="polite">
        <div className="intro-footer-content">
          <div className="intro-tip">
            <div className="intro-tip-copy">
              {currentSlide && <span className="intro-place">{currentSlide.place}</span>}
              <AnimatePresence mode="wait" initial={false}>
                <motion.p
                  key={`${currentImageIndex}-${selectedTip?.tipIndex ?? "pending"}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: reduceMotion ? 0.12 : 0.3 }}
                >
                  {currentSlide && selectedTip?.imageIndex === currentImageIndex
                    ? currentSlide.tips[selectedTip.tipIndex]
                    : ""}
                </motion.p>
              </AnimatePresence>
            </div>
          </div>

          <div className="intro-footer-status">
            <div className="intro-status">
              {!connectionError ? (
                <ShieldCheck size={17} />
              ) : (
                <RefreshCw size={17} />
              )}
              <span>{status}</span>
            </div>
            {currentSlide && (
              <a
                className="intro-image-credit"
                href={currentSlide.source}
                target="_blank"
                rel="noreferrer"
              >
                ছবি: {currentSlide.credit} · {currentSlide.license}
              </a>
            )}

            {connectionError && (
              <div className="intro-error">
                <p>{connectionError}</p>
                <button type="button" onClick={retry}>
                  <RefreshCw size={16} />
                  Retry
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="intro-progress" aria-hidden="true">
          <span />
        </div>

      </footer>
    </motion.main>
  );
}

export default Welcome;
