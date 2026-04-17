import faiss
import numpy as np
import os
import pickle
from typing import List, Dict, Any, Optional
from core.config import settings

# Define constants
VECTOR_DIM = 384  # Dimension for all-MiniLM-L6-v2
INDEX_FILE = "faiss_index.bin"
METADATA_FILE = "faiss_metadata.pkl"
MODEL_NAME = 'all-MiniLM-L6-v2'

# Common environment variables used by Hugging Face libs to force offline mode
HF_OFFLINE_ENV_VARS = ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_DATASETS_OFFLINE")

# Try to import SentenceTransformer with error handling
try:
    from sentence_transformers import SentenceTransformer
    SENTENCE_TRANSFORMERS_AVAILABLE = True
except ImportError:
    SENTENCE_TRANSFORMERS_AVAILABLE = False
    print("Warning: sentence-transformers not available")

def _env_truthy(name: str, default: str = "false") -> bool:
    return os.getenv(name, default).strip().lower() in {"true", "1", "yes", "y", "on"}

def _should_force_offline() -> bool:
    # User-controlled switches
    if _env_truthy("VECTOR_SEARCH_OFFLINE", "false"):
        return True
    # Default behavior: avoid network calls unless explicitly allowed
    # This prevents Hugging Face retry storms on machines without DNS/internet.
    if not _env_truthy("VECTOR_SEARCH_ALLOW_DOWNLOAD", "false"):
        return True
    # Respect HF/Transformers offline flags if already set
    for k in HF_OFFLINE_ENV_VARS:
        if _env_truthy(k, "false"):
            return True
    return False

def _ensure_hf_offline_env():
    # Ensures the underlying HF hub code doesn't try network calls.
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
    os.environ.setdefault("HF_DATASETS_OFFLINE", "1")

class VectorStore:
    _instance = None
    
    def __new__(cls):
        if cls._instance is None:
            cls._instance = super(VectorStore, cls).__new__(cls)
            cls._instance.index = None
            cls._instance.metadata = []  # List of dicts, parallel to index
            cls._instance.model = None
            cls._instance.index_path = os.path.join(settings.MEDIA_ROOT, INDEX_FILE)
            cls._instance.metadata_path = os.path.join(settings.MEDIA_ROOT, METADATA_FILE)
            cls._instance._load_or_create()
        return cls._instance

    def _load_or_create(self):
        # Check if vector search is enabled via environment variable
        enable_vector_search = os.getenv('ENABLE_VECTOR_SEARCH', 'true').lower() in ['true', '1', 'yes']
        
        if not enable_vector_search:
            print("Vector search disabled via ENABLE_VECTOR_SEARCH environment variable")
            self.model = None
            self.model_available = False
            self.index = None
            self.metadata = []
            return
        
        # Initialize model with error handling
        self.model = None
        self.model_available = False
        
        if SENTENCE_TRANSFORMERS_AVAILABLE:
            try:
                print(f"Loading embedding model: {MODEL_NAME}...")
                cache_dir = os.getenv("VECTOR_MODEL_CACHE_DIR")  # optional, can point to pre-downloaded folder
                force_offline = _should_force_offline()

                # Always try cache-only first when offline/default-no-download mode.
                if force_offline:
                    _ensure_hf_offline_env()
                    print("Vector search: cache-only mode (no downloads).")
                    self.model = SentenceTransformer(
                        MODEL_NAME,
                        cache_folder=cache_dir,
                        local_files_only=True,
                    )
                else:
                    try:
                        # Downloads explicitly allowed
                        print("Vector search: downloads allowed (may fetch model if missing).")
                        self.model = SentenceTransformer(MODEL_NAME, cache_folder=cache_dir)
                    except Exception as model_error:
                        # Fallback: cache-only mode (prevents repeated network retries when offline/DNS issues)
                        print(f"Failed to load model online: {model_error}")
                        print("Falling back to offline cache-only loading...")
                        _ensure_hf_offline_env()
                        self.model = SentenceTransformer(
                            MODEL_NAME,
                            cache_folder=cache_dir,
                            local_files_only=True,
                        )

                self.model_available = True
                print(f"Successfully loaded embedding model: {MODEL_NAME}")
                    
            except Exception as e:
                print(f"Warning: Failed to load embedding model: {e}")
                print("Vector search functionality will be disabled")
                print("To enable vector search later:")
                print("- Ensure the model is available in cache (or set VECTOR_MODEL_CACHE_DIR)")
                print("- Optionally unset VECTOR_SEARCH_OFFLINE (or restore internet/DNS)")
                self.model_available = False
        else:
            print("Warning: sentence-transformers not available, vector search disabled")
        
        # Initialize FAISS index regardless of model availability
        if os.path.exists(self.index_path) and os.path.exists(self.metadata_path):
            try:
                print("Loading existing FAISS index...")
                self.index = faiss.read_index(self.index_path)
                with open(self.metadata_path, 'rb') as f:
                    self.metadata = pickle.load(f)
            except Exception as e:
                print(f"Warning: Failed to load existing index: {e}")
                self._create_new_index()
        else:
            self._create_new_index()
    
    def _create_new_index(self):
        """Create a new FAISS index"""
        print("Creating new FAISS index...")
        try:
            # Using IndexFlatIP for Inner Product (Cosine Similarity on normalized vectors)
            self.index = faiss.IndexFlatIP(VECTOR_DIM)
            self.metadata = []
        except Exception as e:
            print(f"Warning: Failed to create FAISS index: {e}")
            self.index = None
            self.metadata = []

    def save(self):
        if not self.index:
            print("Warning: Cannot save - no index available")
            return
            
        try:
            if not os.path.exists(settings.MEDIA_ROOT):
                os.makedirs(settings.MEDIA_ROOT)
                
            faiss.write_index(self.index, self.index_path)
            with open(self.metadata_path, 'wb') as f:
                pickle.dump(self.metadata, f)
            print("FAISS index saved.")
        except Exception as e:
            print(f"Warning: Failed to save FAISS index: {e}")

    def add_chunks(self, chunks: List[Dict[str, Any]]):
        """
        chunks: List of dictionaries. Must contain 'markdown_content'.
        Adds vectors to index and metadata to list.
        """
        if not chunks:
            return
        
        # Check if model and index are available
        if not self.model_available or not self.model or not self.index:
            print("Warning: Vector indexing skipped - model or index not available")
            return
        
        try:
            texts = [c.get("markdown_content", "") for c in chunks]
            embeddings = self.model.encode(texts)
            faiss.normalize_L2(embeddings) # Normalize for Cosine Similarity via IP index
            
            self.index.add(embeddings)
            
            # Store metadata (exclude embeddings themselves)
            for c in chunks:
                self.metadata.append({
                    "document_id": c.get("document_id"),
                    "chunk_index": c.get("chunk_index"),
                    "markdown_content": c.get("markdown_content"),
                    "page_number": c.get("page_number"),
                    # Add other fields as needed for context
                })
                
            self.save()
        except Exception as e:
            print(f"Warning: Failed to add chunks to vector index: {e}")

    def search(self, query: str, k: int = 5, document_id: str = None) -> List[Dict[str, Any]]:
        # Check if model and index are available
        if not self.model_available or not self.model or not self.index:
            print("Warning: Vector search not available - model or index not loaded")
            return []
        
        try:
            query_vector = self.model.encode([query])
            faiss.normalize_L2(query_vector)
            
            # Determine how many to fetch initially to filter post-hoc if filtering is needed
            # FAISS IDSelector is complex with Flat index without IDMap, easiest is to fetch more and filter in python
            # Or use IDMap. For simplicity in this "complete integration file", we'll fetch k*4 and filter.
            
            search_k = k * 10 if document_id else k
            
            distances, indices = self.index.search(query_vector, search_k)
            
            results = []
            for i, idx in enumerate(indices[0]):
                if idx == -1: continue
                
                meta = self.metadata[idx]
                
                if document_id and meta.get("document_id") != document_id:
                    continue
                    
                results.append({
                    "score": float(distances[0][i]),
                    "metadata": meta
                })
                
                if len(results) >= k:
                    break
                    
            return results
        except Exception as e:
            print(f"Warning: Vector search failed: {e}")
            return []

    def delete_document(self, document_id: str):
        """
        Deletes documents from the index.
        FAISS IndexFlat doesn't support remove_ids easily without rebuilding or IDMap.
        Rebuilding is safer for this scale.
        """
        # If no index or model, just skip - deletion will still work for DB/files
        if not self.index:
            print(f"Warning: No index available, skipping vector deletion for {document_id}")
            return
            
        new_metadata = []
        keep_indices = []
        
        for i, meta in enumerate(self.metadata):
            if meta.get("document_id") != document_id:
                new_metadata.append(meta)
                keep_indices.append(i)
                
        if len(new_metadata) == len(self.metadata):
            print(f"Document {document_id} not found in vector index")
            return # Nothing to delete
            
        # If model is not available, we can't rebuild the index
        # But we can still update metadata and reset the index
        if not self.model_available or not self.model:
            print(f"Warning: Model not available, clearing index for {document_id}")
            self.metadata = new_metadata
            if not new_metadata:
                self.index.reset()
            self.save()
            return
            
        # Rebuild index with model
        print(f"Rebuilding index to remove {document_id}...")
        
        try:
            # RECONSTRUCTION STRATEGY:
            # 1. Reset Index
            self.index = faiss.IndexFlatIP(VECTOR_DIM)
            # 2. Re-add all remaining items
            
            self.metadata = new_metadata
            if not new_metadata:
                self.index.reset()
            else:
                self.index.reset()
                texts = [m.get("markdown_content", "") for m in new_metadata]
                embeddings = self.model.encode(texts)
                faiss.normalize_L2(embeddings)
                self.index.add(embeddings)
                
            self.save()
            print(f"Successfully removed {document_id} from vector index")
        except Exception as e:
            print(f"Warning: Failed to delete document from vector index: {e}")
            # Don't raise - allow deletion to continue even if vector update fails

# Global instance
vector_store = VectorStore()
