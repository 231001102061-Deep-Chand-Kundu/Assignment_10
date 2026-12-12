import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./app.css";
import "./App.css";

const API_KEY = "3c76347e";
const API_BASE = "https://www.omdbapi.com/";
const FAVORITES_STORAGE_KEY = "omdb_movie_favorites_v1";
const QUICK_SEARCHES = ["Batman", "Inception", "Interstellar", "Spider-Man", "Dune", "The Matrix"];

function loadFavorites() {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function getPageWindow(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);

  if (start > 2) pages.push("ellipsis-left");
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < totalPages - 1) pages.push("ellipsis-right");
  pages.push(totalPages);

  return pages;
}

function PosterImage({ src, alt, className = "" }) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  if (!src || src === "N/A" || hasError) {
    return (
      <div className={`poster-fallback ${className}`} aria-label={`${alt} poster unavailable`}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M7 4v16M17 4v16M3 8h4M3 12h4M3 16h4M17 8h4M17 12h4M17 16h4" />
        </svg>
        <span>No Poster</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`${alt} poster`}
      className={className}
      loading="lazy"
      onError={() => setHasError(true)}
    />
  );
}

export default function App() {
  const [searchInput, setSearchInput] = useState("Batman");
  const [debouncedQuery, setDebouncedQuery] = useState("Batman");
  const [mediaType, setMediaType] = useState("all");
  const [page, setPage] = useState(1);
  const [activeTab, setActiveTab] = useState("discover"); // "discover" | "favorites"

  const [movies, setMovies] = useState([]);
  const [totalResults, setTotalResults] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [favorites, setFavorites] = useState(loadFavorites);

  const [selectedId, setSelectedId] = useState(null);
  const [movieDetails, setMovieDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");

  const searchCacheRef = useRef(new Map());
  const detailsCacheRef = useRef(new Map());

  // Persist favorites
  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(favorites));
    } catch {
      // Ignore storage quota errors
    }
  }, [favorites]);

  // Debounce search input (450ms)
  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = setTimeout(() => {
      setDebouncedQuery((prev) => {
        if (prev !== trimmed) setPage(1);
        return trimmed;
      });
    }, 450);

    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch search results with AbortController + response caching
  useEffect(() => {
    if (!debouncedQuery) {
      setMovies([]);
      setTotalResults(0);
      setError("");
      setLoading(false);
      return;
    }

    if (debouncedQuery.length < 2) {
      setMovies([]);
      setTotalResults(0);
      setError("Enter at least 2 characters to search.");
      setLoading(false);
      return;
    }

    const cacheKey = `${debouncedQuery.toLowerCase()}|${mediaType}|${page}`;
    const cached = searchCacheRef.current.get(cacheKey);
    if (cached) {
      setMovies(cached.items);
      setTotalResults(cached.total);
      setError("");
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError("");

    const params = new URLSearchParams({
      apikey: API_KEY,
      s: debouncedQuery,
      page: String(page),
    });
    if (mediaType !== "all") {
      params.set("type", mediaType);
    }

    fetch(`${API_BASE}?${params.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error("Network error while contacting OMDb.");
        return res.json();
      })
      .then((data) => {
        if (data.Response === "False") {
          setMovies([]);
          setTotalResults(0);
          setError(data.Error || "No movies found.");
          return;
        }

        // Deduplicate OMDb search items by imdbID
        const seen = new Set();
        const uniqueItems = (data.Search || []).filter((item) => {
          if (seen.has(item.imdbID)) return false;
          seen.add(item.imdbID);
          return true;
        });

        const total = Number.parseInt(data.totalResults, 10) || uniqueItems.length;
        searchCacheRef.current.set(cacheKey, { items: uniqueItems, total });
        setMovies(uniqueItems);
        setTotalResults(total);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setError(err.message || "Failed to fetch movies.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [debouncedQuery, mediaType, page]);

  // Fetch full movie details & ratings when a movie is selected
  useEffect(() => {
    if (!selectedId) {
      setMovieDetails(null);
      setDetailsError("");
      return;
    }

    const cached = detailsCacheRef.current.get(selectedId);
    if (cached) {
      setMovieDetails(cached);
      setDetailsError("");
      setDetailsLoading(false);
      return;
    }

    const controller = new AbortController();
    setDetailsLoading(true);
    setDetailsError("");
    setMovieDetails(null);

    const params = new URLSearchParams({
      apikey: API_KEY,
      i: selectedId,
      plot: "full",
    });

    fetch(`${API_BASE}?${params.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load movie details.");
        return res.json();
      })
      .then((data) => {
        if (data.Response === "False") {
          setDetailsError(data.Error || "Movie details unavailable.");
          return;
        }
        detailsCacheRef.current.set(selectedId, data);
        setMovieDetails(data);
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setDetailsError(err.message || "Could not load movie details.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setDetailsLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedId]);

  // Close modal with Escape & prevent background scroll
  useEffect(() => {
    if (!selectedId) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e) => {
      if (e.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [selectedId]);

  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.imdbID)), [favorites]);

  const toggleFavorite = useCallback((movie) => {
    if (!movie?.imdbID) return;
    setFavorites((prev) => {
      const exists = prev.some((item) => item.imdbID === movie.imdbID);
      if (exists) {
        return prev.filter((item) => item.imdbID !== movie.imdbID);
      }
      const entry = {
        imdbID: movie.imdbID,
        Title: movie.Title,
        Year: movie.Year,
        Type: movie.Type,
        Poster: movie.Poster,
        imdbRating: movie.imdbRating && movie.imdbRating !== "N/A" ? movie.imdbRating : undefined,
      };
      return [entry, ...prev];
    });
  }, []);

  const handleInstantSearch = (e) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    setActiveTab("discover");
    setPage(1);
    setDebouncedQuery(trimmed);
  };

  const handleQuickPick = (title) => {
    setActiveTab("discover");
    setSearchInput(title);
    setPage(1);
    setDebouncedQuery(title);
  };

  const handleTypeChange = (nextType) => {
    setMediaType(nextType);
    setPage(1);
  };

  const handlePageChange = (nextPage) => {
    setPage(nextPage);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const totalPages = Math.ceil(totalResults / 10);
  const pageNumbers = useMemo(() => getPageWindow(page, totalPages), [page, totalPages]);
  const displayedMovies = activeTab === "favorites" ? favorites : movies;

  return (
    <div className="app-shell">
      {/* Top Navbar */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand" onClick={() => setActiveTab("discover")} role="button" tabIndex={0}>
            <span className="brand-badge">🎬</span>
            <div>
              <h1>CineVault</h1>
              <p>OMDb Movie Explorer</p>
            </div>
          </div>

          <nav className="nav-tabs" aria-label="Primary views">
            <button
              type="button"
              className={`nav-tab ${activeTab === "discover" ? "is-active" : ""}`}
              onClick={() => setActiveTab("discover")}
            >
              Discover
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === "favorites" ? "is-active" : ""}`}
              onClick={() => setActiveTab("favorites")}
            >
              Favorites
              <span className="fav-count">{favorites.length}</span>
            </button>
          </nav>
        </div>
      </header>

      <main className="main-content">
        {/* Search & Filter Hero */}
        {activeTab === "discover" && (
          <section className="search-panel">
            <form className="search-form" onSubmit={handleInstantSearch}>
              <div className="search-input-wrap">
                <svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.35-4.35" />
                </svg>
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search movies, series, or titles..."
                  aria-label="Search movies"
                />
                {searchInput && (
                  <button
                    type="button"
                    className="clear-btn"
                    onClick={() => {
                      setSearchInput("");
                      setDebouncedQuery("");
                    }}
                    aria-label="Clear search"
                  >
                    ×
                  </button>
                )}
              </div>

              <div className="type-pills" role="group" aria-label="Media type filter">
                {[
                  { value: "all", label: "All" },
                  { value: "movie", label: "Movies" },
                  { value: "series", label: "Series" },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`type-pill ${mediaType === opt.value ? "is-active" : ""}`}
                    onClick={() => handleTypeChange(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button type="submit" className="search-submit-btn">
                Search
              </button>
            </form>

            <div className="quick-row">
              <div className="quick-chips">
                <span className="quick-label">Try:</span>
                {QUICK_SEARCHES.map((title) => (
                  <button
                    key={title}
                    type="button"
                    className={`quick-chip ${debouncedQuery.toLowerCase() === title.toLowerCase() ? "is-active" : ""}`}
                    onClick={() => handleQuickPick(title)}
                  >
                    {title}
                  </button>
                ))}
              </div>

              {/* Select directly from saved Favorites */}
              {favorites.length > 0 && (
                <div className="fav-quick-select">
                  <label htmlFor="favorite-select">Jump to Favorite:</label>
                  <select
                    id="favorite-select"
                    value=""
                    onChange={(e) => {
                      if (e.target.value) setSelectedId(e.target.value);
                    }}
                  >
                    <option value="">Select a saved title ({favorites.length})</option>
                    {favorites.map((fav) => (
                      <option key={fav.imdbID} value={fav.imdbID}>
                        {fav.Title} ({fav.Year})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Section Summary Bar */}
        <section className="results-bar">
          {activeTab === "discover" ? (
            <>
              <div>
                <h2>
                  {debouncedQuery ? (
                    <>
                      Results for <span>&ldquo;{debouncedQuery}&rdquo;</span>
                    </>
                  ) : (
                    "Start Exploring"
                  )}
                </h2>
                <p>
                  {loading
                    ? "Searching OMDb catalog..."
                    : totalResults > 0
                    ? `Showing page ${page} of ${totalPages} (${totalResults.toLocaleString()} total matches)`
                    : "Search by title above or pick a suggestion."}
                </p>
              </div>
            </>
          ) : (
            <div className="favorites-header">
              <div>
                <h2>Your Saved Favorites</h2>
                <p>
                  {favorites.length > 0
                    ? `${favorites.length} saved title${favorites.length === 1 ? "" : "s"} — click any card to view full ratings & details.`
                    : "No favorites yet. Click the heart on any movie card to save it here."}
                </p>
              </div>
              {favorites.length > 0 && (
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setFavorites([])}
                >
                  Clear All Favorites
                </button>
              )}
            </div>
          )}
        </section>

        {/* Loading Skeletons */}
        {activeTab === "discover" && loading && (
          <div className="movie-grid" aria-busy="true">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div key={idx} className="movie-card skeleton-card">
                <div className="skeleton-poster" />
                <div className="skeleton-line wide" />
                <div className="skeleton-line short" />
              </div>
            ))}
          </div>
        )}

        {/* Error / Empty States */}
        {activeTab === "discover" && !loading && error && (
          <div className="empty-box">
            <span className="empty-emoji">🎞️</span>
            <h3>No Matches Found</h3>
            <p>{error}</p>
          </div>
        )}

        {activeTab === "favorites" && favorites.length === 0 && (
          <div className="empty-box">
            <span className="empty-emoji">⭐</span>
            <h3>Your Favorites List is Empty</h3>
            <p>Browse movies in Discover and add titles to build your personal watchlist.</p>
            <button
              type="button"
              className="search-submit-btn"
              onClick={() => setActiveTab("discover")}
            >
              Browse Movies
            </button>
          </div>
        )}

        {/* Movie Cards Grid */}
        {((activeTab === "discover" && !loading && !error && displayedMovies.length > 0) ||
          (activeTab === "favorites" && displayedMovies.length > 0)) && (
          <section className="movie-grid">
            {displayedMovies.map((movie) => {
              const isFav = favoriteIds.has(movie.imdbID);
              return (
                <article
                  key={movie.imdbID}
                  className="movie-card"
                  onClick={() => setSelectedId(movie.imdbID)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedId(movie.imdbID);
                    }
                  }}
                  tabIndex={0}
                  role="button"
                  aria-label={`View details for ${movie.Title}`}
                >
                  <div className="poster-box">
                    <PosterImage src={movie.Poster} alt={movie.Title} className="poster-img" />
                    <span className="type-badge">{movie.Type || "movie"}</span>
                    <button
                      type="button"
                      className={`fav-icon-btn ${isFav ? "is-favorited" : ""}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavorite(movie);
                      }}
                      aria-label={isFav ? `Remove ${movie.Title} from favorites` : `Add ${movie.Title} to favorites`}
                      title={isFav ? "Remove from Favorites" : "Add to Favorites"}
                    >
                      {isFav ? "♥" : "♡"}
                    </button>
                  </div>

                  <div className="card-body">
                    <h3 title={movie.Title}>{movie.Title}</h3>
                    <div className="card-meta">
                      <span>{movie.Year}</span>
                      {movie.imdbRating && (
                        <span className="inline-rating">★ {movie.imdbRating}</span>
                      )}
                      <span className="details-link">Details →</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </section>
        )}

        {/* Pagination */}
        {activeTab === "discover" && !loading && !error && totalPages > 1 && (
          <nav className="pagination" aria-label="Search results pagination">
            <button
              type="button"
              className="page-btn"
              disabled={page <= 1}
              onClick={() => handlePageChange(page - 1)}
            >
              ← Prev
            </button>

            <div className="page-numbers">
              {pageNumbers.map((item) =>
                typeof item === "number" ? (
                  <button
                    key={item}
                    type="button"
                    className={`page-btn ${item === page ? "is-active" : ""}`}
                    onClick={() => handlePageChange(item)}
                    aria-current={item === page ? "page" : undefined}
                  >
                    {item}
                  </button>
                ) : (
                  <span key={item} className="page-ellipsis">
                    …
                  </span>
                )
              )}
            </div>

            <button
              type="button"
              className="page-btn"
              disabled={page >= totalPages}
              onClick={() => handlePageChange(page + 1)}
            >
              Next →
            </button>
          </nav>
        )}
      </main>

      {/* Movie Details & Ratings Modal */}
      {selectedId && (
        <div
          className="modal-backdrop"
          onClick={() => setSelectedId(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Movie details"
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="modal-close"
              onClick={() => setSelectedId(null)}
              aria-label="Close movie details"
            >
              ×
            </button>

            {detailsLoading && (
              <div className="modal-state">
                <div className="spinner" />
                <p>Loading movie details &amp; ratings...</p>
              </div>
            )}

            {detailsError && !detailsLoading && (
              <div className="modal-state">
                <p>{detailsError}</p>
              </div>
            )}

            {movieDetails && !detailsLoading && (
              <div className="modal-layout">
                <div className="modal-poster-col">
                  <PosterImage
                    src={movieDetails.Poster}
                    alt={movieDetails.Title}
                    className="modal-poster"
                  />
                  <button
                    type="button"
                    className={`modal-fav-btn ${favoriteIds.has(movieDetails.imdbID) ? "is-favorited" : ""}`}
                    onClick={() => toggleFavorite(movieDetails)}
                  >
                    {favoriteIds.has(movieDetails.imdbID)
                      ? "♥ Saved in Favorites"
                      : "♡ Add to Favorites"}
                  </button>
                </div>

                <div className="modal-info-col">
                  <div className="modal-title-row">
                    <h2>{movieDetails.Title}</h2>
                    <div className="modal-badges">
                      {movieDetails.Year !== "N/A" && <span className="info-badge">{movieDetails.Year}</span>}
                      {movieDetails.Rated !== "N/A" && <span className="info-badge">{movieDetails.Rated}</span>}
                      {movieDetails.Runtime !== "N/A" && <span className="info-badge">{movieDetails.Runtime}</span>}
                    </div>
                  </div>

                  {movieDetails.Genre && movieDetails.Genre !== "N/A" && (
                    <div className="genre-row">
                      {movieDetails.Genre.split(",").map((g) => (
                        <span key={g.trim()} className="genre-chip">
                          {g.trim()}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Ratings Strip */}
                  <div className="ratings-grid">
                    <div className="rating-card rating-card--imdb">
                      <span className="rating-source">IMDb Score</span>
                      <strong className="rating-value">
                        {movieDetails.imdbRating !== "N/A" ? `★ ${movieDetails.imdbRating}/10` : "N/A"}
                      </strong>
                      {movieDetails.imdbVotes !== "N/A" && (
                        <span className="rating-sub">{movieDetails.imdbVotes} votes</span>
                      )}
                    </div>

                    {movieDetails.Ratings?.filter((r) => r.Source !== "Internet Movie Database").map(
                      (rating) => (
                        <div key={rating.Source} className="rating-card">
                          <span className="rating-source">{rating.Source}</span>
                          <strong className="rating-value">{rating.Value}</strong>
                        </div>
                      )
                    )}

                    {movieDetails.Metascore !== "N/A" &&
                      !movieDetails.Ratings?.some((r) => r.Source === "Metacritic") && (
                        <div className="rating-card">
                          <span className="rating-source">Metascore</span>
                          <strong className="rating-value">{movieDetails.Metascore}/100</strong>
                        </div>
                      )}
                  </div>

                  {movieDetails.Plot && movieDetails.Plot !== "N/A" && (
                    <div className="plot-block">
                      <h4>Synopsis</h4>
                      <p>{movieDetails.Plot}</p>
                    </div>
                  )}

                  <dl className="credits-grid">
                    {movieDetails.Director !== "N/A" && (
                      <div>
                        <dt>Director</dt>
                        <dd>{movieDetails.Director}</dd>
                      </div>
                    )}
                    {movieDetails.Writer !== "N/A" && (
                      <div>
                        <dt>Writers</dt>
                        <dd>{movieDetails.Writer}</dd>
                      </div>
                    )}
                    {movieDetails.Actors !== "N/A" && (
                      <div>
                        <dt>Cast</dt>
                        <dd>{movieDetails.Actors}</dd>
                      </div>
                    )}
                    {movieDetails.Released !== "N/A" && (
                      <div>
                        <dt>Released</dt>
                        <dd>{movieDetails.Released}</dd>
                      </div>
                    )}
                    {movieDetails.Language !== "N/A" && (
                      <div>
                        <dt>Language</dt>
                        <dd>{movieDetails.Language}</dd>
                      </div>
                    )}
                    {movieDetails.BoxOffice && movieDetails.BoxOffice !== "N/A" && (
                      <div>
                        <dt>Box Office</dt>
                        <dd>{movieDetails.BoxOffice}</dd>
                      </div>
                    )}
                    {movieDetails.Awards && movieDetails.Awards !== "N/A" && (
                      <div className="credits-full">
                        <dt>Awards</dt>
                        <dd>{movieDetails.Awards}</dd>
                      </div>
                    )}
                  </dl>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}