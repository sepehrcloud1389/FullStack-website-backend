import type { FastifyInstance } from "fastify";
import { fromNodeHeaders } from "better-auth/node";
import { z } from 'zod'
import { PostStatus, Prisma, UserRole } from '../generated/prisma/client.js'

import { auth } from '../lib/auth.js'
import { prisma } from '../lib/prisma.js'

const createPostSchema = z
  .object({
      title: z.string().trim().min(1).max(160),
      slug: z.string().trim().min(1).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: "Slug must contain lowercase letters, numbers, and hyphens only"}),
      excerpt: z.string().trim().max(300).optional(),
      content: z.string().trim().min(1).max(100_000)
  })
  .strict()

const postParamsSchema = z.object({
    slug: z.string().trim().min(1).max(100)
})

export async function postsRoute(app: FastifyInstance){
    // Create a new post
    app.post("/api/posts", async (request, reply) => {
        // 1. Retrieve the authenticated session
        const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers)})
        
        if (!session) return reply.code(401).send({ error: "Authentication required" })

        // 2. Retrieve the user's current Role from database
        const user = await prisma.user.findUnique({
            where: { id: session.user.id },
            select: { role: true }
        })

        if(!user) return reply.code(401).send({ error: "User not found" })

    // 3. Check the user's permissions
    if (
        user.role !== UserRole.AUTHOR &&
        user.role !== UserRole.ADMIN
    ) {
        return reply.code(403).send({ error: "Insufficent permissions" })
    }

    // 4. Validate the request body
    const bodyResult = createPostSchema.safeParse(request.body)
    
    if(!bodyResult.success){
        return reply.code(400).send({
            error: "Invalid post data",
            detail: bodyResult.error.issues
        })
    }

    // 5. Create the post
    try {
        const post = await prisma.post.create({
            data: {
                ...bodyResult.data,
                authorId: session.user.id,
                status: "DRAFT"
            },
            select: {
                id: true,
                title: true,
                slug: true,
                excerpt: true,
                content: true,
                status: true,
                publishedAt: true,
                authorId: true,
                createdAt: true,
                updatedAt: true
            }
        })

        return reply.code(201).send({
            message: "Post created successfully",
            post
        })
    } catch (error) {
        // 6. Handle dublicate slugs
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"){
            return reply.code(409).send({ error: "A post already exists" })
        }

        throw error
    }
    })

    app.get("/api/posts", async (_request, reply) => {
       const posts = await prisma.post.findMany({
           where: {
               status: PostStatus.PUBLISHED,
               publishedAt: {
                   not: null
               }
           },
           orderBy: [
               { publishedAt: "desc" },
               { id: "desc" }
           ],
           select: {
               id: true,
               title: true,
               slug: true,
               excerpt: true,
               status: true,
               publishedAt: true,
               authorId: true,
               createdAt: true,
               author: {
                   select: {
                       id: true,
                       name: true,
                       image: true
                   }
               }
           }
       })

       return reply.code(200).send({ posts })
    })

    app.get<{ Params: { slug: string} }>("/api/posts/:slug", async (request, reply) => {
        const { slug } = request.params

        const post = await prisma.post.findUnique({
            where: { slug },
            select: {
                id: true,
                title: true,
                slug: true,
                content: true,
                excerpt: true,
                status: true,
                authorId: true,
                publishedAt: true,
                createdAt: true,
                updatedAt: true,
                author: {
                    select: {
                        id: true,
                        name: true,
                        image: true
                    }
                }
            }
        })
        if(!post) return reply.code(404).send({ message: "Post not found"})

        if(post?.status === PostStatus.PUBLISHED && post.publishedAt !== null) return reply.code(200).send({ post })
        const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) })

        if (!session) return reply.code(404).send({ message: "Post not found" })

        const user = await prisma.user.findUnique({
            where: { id: session.user.id },
            select: { role: true }
        })

        if (!user) return reply.code(404).send({ message: "Post not found" })

        const canView = user.role === UserRole.ADMIN || (user.role === UserRole.AUTHOR && post.authorId === session.user.id)

        if (!canView) return reply.code(404).send({ message: "Post not found" })
        return reply.code(200).send({ post })
    })

    app.delete<{ Params: { slug: string } }>("/api/posts/:slug", async (request, reply) => {
        const paramsResult = postParamsSchema.safeParse(request.params)

        if (!paramsResult.success) {
            return reply.code(400).send({
                error: "Invalid post slug",
                details: paramsResult.error.issues
            })
        }

        const session = await auth.api.getSession({
            headers: fromNodeHeaders(request.headers)
        })

        if (!session) {
            return reply.code(401).send({ error: "Authentication required" })
        }

        const post = await prisma.post.findUnique({
            where: { slug: paramsResult.data.slug },
            select: {
                id: true,
                title: true,
                slug: true,
                authorId: true
            }
        })

        if (!post) {
            return reply.code(404).send({ error: "Post not found" })
        }

        const user = await prisma.user.findUnique({
            where: { id: session.user.id },
            select: { role: true }
        })

        if (!user) {
            return reply.code(401).send({ error: "User not found" })
        }

        const isAdmin = user.role === UserRole.ADMIN
        const isAuthorOwner =
            user.role === UserRole.AUTHOR &&
            post.authorId === session.user.id

        if (!isAdmin && !isAuthorOwner) {
            return reply.code(403).send({ error: "Insufficient permissions" })
        }

        try {
            await prisma.post.delete({
                where: { id: post.id }
            })
        } catch (error) {
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === "P2025"
            ) {
                return reply.code(404).send({ error: "Post not found" })
            }

            throw error
        }

        return reply.code(200).send({
            message: "Post deleted successfully",
            post: {
                id: post.id,
                title: post.title,
                slug: post.slug
            }
        })
    })
}
