from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from core.config import settings
from core.database import db
from api import documents, analysis, views, icd_validation
import os

app = FastAPI(title=settings.PROJECT_NAME)

# Ensure media root exists
os.makedirs(settings.MEDIA_ROOT, exist_ok=True)

app.mount("/outputs", StaticFiles(directory=settings.MEDIA_ROOT), name="outputs")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("startup")
async def startup_db_client():
    db.connect()
    # Ensure indexes are created for optimal performance
    from models.db import ensure_indexes
    await ensure_indexes()
    
    # Debug: Print all registered routes
    print("\n=== Registered Routes ===")
    for route in app.routes:
        if hasattr(route, 'methods') and hasattr(route, 'path'):
            print(f"{list(route.methods)} {route.path}")
    print("========================\n")

@app.on_event("shutdown")
async def shutdown_db_client():
    db.close()

app.include_router(documents.router)
# Merging chat/analysis/search into one router inclusion or separating them
# The 'analysis' file I wrote contains /chat, /insight, /reflect, /search/results
app.include_router(analysis.router)
app.include_router(views.router)
app.include_router(icd_validation.router, prefix="/icd")

@app.get("/")
def read_root():
    print("Root endpoint accessed!")
    return {"message": "Humana API is running"}

@app.get("/favicon.ico")
def favicon():
    return {"message": "No favicon available"}

# Catch-all route for any unmatched paths
@app.get("/{path:path}")
def catch_all(path: str):
    return {"message": f"Path '/{path}' not found. API is running on root '/'", "available_endpoints": ["/", "/health", "/docs"]}

@app.get("/health")
def health_check():
    """Health check endpoint that shows the status of various components"""
    from utils.vector_store import vector_store
    
    health_status = {
        "status": "healthy",
        "api": "running",
        "vector_search": "enabled" if vector_store.model_available else "disabled",
        "database": "connected" if db.client else "disconnected"
    }
    
    return health_status
