import asyncio
from contextlib import asynccontextmanager, suppress
from fastapi import FastAPI, APIRouter
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
from lib.db import client, db, ensure_indexes  # noqa: E402
from lib import engine  # noqa: E402
from routers import core, iot, data, chat  # noqa: E402


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.index_task = asyncio.create_task(ensure_indexes())
    await asyncio.to_thread(engine.datasets)
    await asyncio.to_thread(engine.model)
    await core.ensure_seed()
    yield
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()


app = FastAPI(lifespan=lifespan, title="RAYYAN API")
api_router = APIRouter(prefix="/api")


@api_router.get("/")
async def root():
    return {"message": "RAYYAN API", "status": "ok"}


@api_router.get("/health")
async def health():
    return {"status": "ok", "model_loaded": engine.model() is not None, "features": engine.info()["n_features"]}


for r in (core.router, iot.router, data.router, chat.router):
    api_router.include_router(r)

# Include the router in the main app (must stay last route registration)
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)
