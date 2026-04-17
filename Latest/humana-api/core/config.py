
import os
from pydantic_settings import BaseSettings
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

class Settings(BaseSettings):
    PROJECT_NAME: str = "Unified Document Processing API"
    MEDIA_ROOT: str = os.getenv("MEDIA_ROOT", "outputs")
    MONGO_URI: str = os.getenv("MONGO_URI", "mongodb://localhost:27017")
    DB_NAME: str = "humana_db"

    class Config:
        case_sensitive = True

settings = Settings()
